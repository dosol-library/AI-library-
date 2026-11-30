#!/usr/bin/env python3
"""ai-office/scripts/test-ui.py — 실제 브라우저로 화면 동작을 검사하고 스크린샷을 남깁니다.

    PLAYWRIGHT_BROWSERS_PATH=... python3 scripts/test-ui.py

검사 항목: 로그인 → 방 렌더(비서 4명) → 메시지 전송 → 출첵 → 수다모드 → 캐릭터 클릭 → 확대/축소
결과물: preview.png / preview-talkmode.png / preview-mobile.png / preview-login.png
"""
import os
import sys
import base64
import tempfile
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("OFFICE_URL", "http://127.0.0.1:4317")
PASSWORD = os.environ.get("OFFICE_PASSWORD", "doongi-office")
OUT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# 테스트용 10x10 PNG
with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as fp:
    fp.write(
        base64.b64decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M+AFzCOKhhVMAIVAADhWQIBh6X0WQAAAABJRU5ErkJggg=="
        )
    )
    TMP_IMAGE = fp.name

passes = []
failures = []


def check(label, fn):
    try:
        fn()
        passes.append(label)
        print(f"  ✓ {label}")
    except Exception as exc:  # noqa: BLE001
        failures.append(f"{label}: {exc}")
        print(f"  ✗ {label} — {exc}")


def login(page):
    page.goto(f"{BASE}/login.html", wait_until="networkidle")
    page.fill("#password", PASSWORD)
    page.click("#login-btn")
    page.wait_for_url(f"{BASE}/", timeout=10000)
    page.wait_for_selector(".agent-sprite", timeout=10000)
    page.wait_for_timeout(900)


def main():
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ── 1. 스크린샷 (데이터를 건드리기 전, 깨끗한 상태) ──
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2)
        page = ctx.new_page()
        page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))

        login(page)
        page.screenshot(path=os.path.join(OUT, "preview.png"))

        page.click("#talk-toggle")
        page.wait_for_timeout(600)
        page.screenshot(path=os.path.join(OUT, "preview-talkmode.png"))
        page.click("#talk-toggle")
        page.wait_for_timeout(300)

        shot = ctx.new_page()
        shot.goto(f"{BASE}/login.html", wait_until="networkidle")
        shot.wait_for_timeout(500)
        shot.screenshot(path=os.path.join(OUT, "preview-login.png"))
        shot.close()

        mctx = browser.new_context(
            viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True
        )
        mpage = mctx.new_page()
        mpage.on("pageerror", lambda e: errors.append(f"[mobile pageerror] {e}"))
        login(mpage)
        check("모바일에서도 방 렌더", lambda: expect(mpage.locator(".agent-sprite")).to_have_count(4))
        mpage.screenshot(path=os.path.join(OUT, "preview-mobile.png"), full_page=True)
        mctx.close()

        # ── 2. 동작 검사 ──
        check("방에 비서 4명이 앉아 있음", lambda: expect(page.locator(".agent-sprite")).to_have_count(4))
        check("근무 카운터 표시", lambda: expect(page.locator('[data-count="online"]')).to_have_text("3"))
        check(
            "말풍선은 기본적으로 숨김",
            lambda: expect(page.locator(".bubble-anchor.show-bubble")).to_have_count(0),
        )

        page.fill("#input", "오늘 오후 3시에 치과 예약 확인 부탁해!")
        page.press("#input", "Enter")
        check(
            "보낸 글이 내 말풍선으로 추가됨",
            lambda: expect(page.locator(".msg.own .text").last).to_have_text("오늘 오후 3시에 치과 예약 확인 부탁해!"),
        )

        # 이미지 첨부
        page.set_input_files("#file", TMP_IMAGE)
        page.wait_for_timeout(600)
        check("이미지 첨부 미리보기 표시", lambda: expect(page.locator("#attach-preview")).to_be_visible())
        page.fill("#input", "사진도 같이 보낼게")
        page.click("#send")
        page.wait_for_timeout(800)
        check("이미지가 포함된 메시지 전송", lambda: expect(page.locator(".msg.own .text img").last).to_be_visible())

        page.click("#checkin")
        page.wait_for_timeout(700)
        check("출첵 배지 갱신", lambda: expect(page.locator("#checkin-badge")).to_have_text("오늘 출첵 1"))

        page.click("#talk-toggle")
        page.wait_for_timeout(500)
        check("수다모드 말풍선 표시", lambda: expect(page.locator(".bubble-anchor.show-bubble").first).to_be_visible())
        page.click("#talk-toggle")
        page.wait_for_timeout(300)

        page.locator(".agent-sprite").first.click()
        page.wait_for_timeout(400)
        check("캐릭터 클릭 시 말풍선", lambda: expect(page.locator(".bubble-anchor.show-bubble")).to_have_count(1))
        page.locator(".agent-sprite").first.click()

        page.click('[data-zoom="in"]')
        page.wait_for_timeout(300)
        check("확대 버튼 동작", lambda: expect(page.locator("#stage")).to_have_css("--zoom", "1.12"))
        page.click('[data-zoom="reset"]')
        page.wait_for_timeout(300)

        page.locator(".roster-chip").nth(1).click()
        page.wait_for_timeout(300)
        check("로스터 클릭 → 말풍선", lambda: expect(page.locator(".bubble-anchor.show-bubble")).to_have_count(1))

        ctx.close()
        browser.close()

    print(f"\n결과: {len(passes)} 통과 / {len(failures)} 실패")
    if errors:
        print("콘솔 오류:")
        for e in errors:
            print(" ", e)
    if failures or errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
