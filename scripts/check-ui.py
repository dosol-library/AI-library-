#!/usr/bin/env python3
"""ai-office/scripts/check-ui.py — 실제 브라우저로 「도솔의 비서실」 화면을 검사하고 스크린샷을 남깁니다.

    PLAYWRIGHT_BROWSERS_PATH=... python3 scripts/check-ui.py
    OFFICE_URL=https://your-worker.workers.dev OFFICE_PASSWORD=... python3 scripts/check-ui.py

검사: 로그인 → 5개 섹션·핀·KPI·필터 → 항목 추가/체크/메모/상태/삭제 → 심부름 입력 → 출첵 → 검색 → 도솔 상태
결과물: {PREVIEW_PREFIX}.png (데스크톱) / {PREVIEW_PREFIX}-mobile.png (모바일)
데이터: 검사 중 만든 항목은 끝나기 전에 화면에서 삭제합니다.
"""
import os
import sys
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("OFFICE_URL", "http://127.0.0.1:4317")
PASSWORD = os.environ.get("OFFICE_PASSWORD", "doongi-office")
PREFIX = os.environ.get("PREVIEW_PREFIX", "preview-dosol")
OUT = os.environ.get("PREVIEW_DIR", os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DESKTOP_SHOT = os.path.join(OUT, f"{PREFIX}.png")
MOBILE_SHOT = os.path.join(OUT, f"{PREFIX}-mobile.png")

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
    page.wait_for_url(f"{BASE}/", timeout=15000)
    page.wait_for_selector("#sections .group", timeout=15000)
    page.wait_for_timeout(700)


def ensure_detail(page, row):
    """행의 메모 영역을 열린 상태로 만듭니다."""
    detail = row.locator("xpath=following-sibling::li[1]")
    if detail.is_hidden():
        row.locator(".row-more").click()
        page.wait_for_timeout(250)
    return detail


def delete_row(page, row):
    """행을 열고 삭제(두 번 누르기)까지 실행합니다."""
    detail = ensure_detail(page, row)
    detail.locator('[data-act="delete"]').click()
    detail.locator('[data-act="delete"]').click()
    expect(row).to_have_count(0)


def main():
    console_errors = []
    page_errors = []
    failed_requests = []

    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ── 데스크톱 ──
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2)
        page = ctx.new_page()
        page.on("console", lambda m: console_errors.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: page_errors.append(f"[pageerror] {e}"))
        page.on("requestfailed", lambda r: failed_requests.append(f"[requestfailed] {r.url}"))

        login(page)

        # 로그인 화면 안내문 확인용 스크린샷
        shot = ctx.new_page()
        shot.goto(f"{BASE}/login.html", wait_until="networkidle")
        shot.wait_for_timeout(400)
        shot.screenshot(path=os.path.join(OUT, f"{PREFIX}-login.png"))
        shot.close()

        page.screenshot(path=DESKTOP_SHOT)

        check("섹션 5개", lambda: expect(page.locator("#sections .group")).to_have_count(5))
        check("히어로 핀 4개", lambda: expect(page.locator(".pin")).to_have_count(4))
        check("KPI 4칸", lambda: expect(page.locator(".kpi")).to_have_count(4))
        check("필터 알약 6개", lambda: expect(page.locator(".pill")).to_have_count(6))
        check("날짜 뱃지", lambda: expect(page.locator("#today-badge")).to_contain_text("월"))
        check("도솔 상태 뱃지", lambda: expect(page.locator("#status-label")).to_have_text("근무중"))
        check(
            "3D 도솔 이미지 표시",
            lambda: (
                page.evaluate("document.querySelector('#scene-img').naturalWidth") > 500
                or (_ for _ in ()).throw(AssertionError("이미지를 불러오지 못했습니다"))
            ),
        )
        check("오늘 요약 박스", lambda: expect(page.locator("#sec-today .brief")).to_be_visible())
        check("심부름 입력창", lambda: expect(page.locator("#sec-errands .errand-form")).to_be_visible())

        # 핀 → 필터 이동
        page.locator('.pin[data-target="schedule"]').click()
        page.wait_for_timeout(900)
        check(
            "핀 클릭 시 일정 필터",
            lambda: (
                page.evaluate("document.querySelector('.pill[data-filter=\\'schedule\\']').classList.contains('is-active')")
                or (_ for _ in ()).throw(AssertionError("필터가 켜지지 않음"))
            ),
        )
        check("일정 섹션만 표시", lambda: expect(page.locator("#sections .group")).to_have_count(1))
        page.locator('.pill[data-filter="all"]').click()
        page.wait_for_timeout(400)
        check("전체로 복귀", lambda: expect(page.locator("#sections .group")).to_have_count(5))

        # 항목 추가 → 체크 → 메모 → 상태 → 삭제
        schedule = page.locator("#sec-schedule")
        schedule.locator(".add-toggle").click()
        form = schedule.locator(".add-form")
        form.locator("input[name=title]").fill("테스트 점검 항목")
        form.locator("input[name=title]").press("Enter")
        page.wait_for_timeout(800)
        row = page.locator("#sec-schedule .row", has_text="테스트 점검 항목")
        check("항목 추가", lambda: expect(row).to_have_count(1))

        row.locator(".check").click()
        page.wait_for_timeout(800)
        check(
            "체크 토글",
            lambda: (
                page.evaluate(
                    "[...document.querySelectorAll('#sec-schedule .row')].some(r => r.textContent.includes('테스트 점검 항목') && r.classList.contains('is-done'))"
                )
                or (_ for _ in ()).throw(AssertionError("완료 표시가 되지 않음"))
            ),
        )
        row.locator(".check").click()
        page.wait_for_timeout(700)

        detail = ensure_detail(page, row)
        detail.locator("textarea").fill("도솔: 점검용 메모를 남겼어요")
        detail.locator('[data-act="save"]').click()
        page.wait_for_timeout(900)
        row = page.locator("#sec-schedule .row", has_text="테스트 점검 항목")
        check("메모 저장(메모 표시)", lambda: expect(row.locator(".note-flag")).to_be_visible())

        row.locator(".badge").click()
        page.wait_for_timeout(1000)
        row = page.locator("#sec-schedule .row", has_text="테스트 점검 항목")
        check("상태 토글(진행중)", lambda: expect(row.locator(".badge")).to_have_text("진행중"))

        delete_row(page, row)
        check("항목 삭제", lambda: expect(page.locator("#sec-schedule .row", has_text="테스트 점검 항목")).to_have_count(0))

        # 심부름 한 줄 입력
        errands = page.locator("#sec-errands")
        errands.locator(".errand-form input").fill("테스트 심부름입니다")
        errands.locator(".errand-form button").click()
        page.wait_for_timeout(900)
        errand_row = page.locator("#sec-errands .row", has_text="테스트 심부름입니다")
        check("심부름 입력", lambda: expect(errand_row).to_have_count(1))
        delete_row(page, errand_row)

        # 출첵
        before = page.locator("#checkin-count").inner_text()
        page.click("#checkin-btn")
        page.wait_for_timeout(900)
        check("출첵 기록", lambda: expect(page.locator("#checkin-count")).not_to_have_text(before))

        # 검색
        page.fill("#search", "스케일링")
        page.wait_for_timeout(600)
        check("검색 결과 1개 섹션", lambda: expect(page.locator("#sections .group")).to_have_count(1))
        check("검색 결과 제목", lambda: expect(page.locator("#sections .row-title")).to_contain_text("스케일링"))
        page.fill("#search", "")
        page.wait_for_timeout(500)

        # 도솔 상태 변경
        page.click("#status-badge")
        page.wait_for_timeout(300)
        page.locator('#status-pop [data-status="away"]').click()
        page.wait_for_timeout(900)
        check("자리비움 표시", lambda: expect(page.locator("#status-label")).to_have_text("자리비움"))
        page.click("#status-badge")
        page.wait_for_timeout(300)
        page.locator('#status-pop [data-status="online"]').click()
        page.wait_for_timeout(900)
        check("근무중 복귀", lambda: expect(page.locator("#status-label")).to_have_text("근무중"))

        # 확대/축소
        page.click('[data-zoom="in"]')
        page.wait_for_timeout(300)
        check(
            "확대 버튼",
            lambda: (
                "scale" in page.evaluate("document.querySelector('#scene-inner').style.transform")
                or (_ for _ in ()).throw(AssertionError("확대가 적용되지 않음"))
            ),
        )
        page.click('[data-zoom="reset"]')
        page.wait_for_timeout(300)

        # 콘솔 오류 확인 후 다시 깨끗한 화면 저장 (토스트가 사라진 뒤)
        page.wait_for_timeout(3200)
        page.screenshot(path=DESKTOP_SHOT)

        ctx.close()

        # ── 모바일 ──
        mctx = browser.new_context(
            viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True
        )
        mpage = mctx.new_page()
        mpage.on("console", lambda m: console_errors.append(f"[mobile {m.type}] {m.text}") if m.type == "error" else None)
        mpage.on("pageerror", lambda e: page_errors.append(f"[mobile pageerror] {e}"))
        login(mpage)
        check("모바일 섹션 5개", lambda: expect(mpage.locator("#sections .group")).to_have_count(5))
        check("모바일 KPI 2열", lambda: expect(mpage.locator(".kpi")).to_have_count(4))
        overflow = mpage.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
        check("가로 스크롤 없음", lambda: (overflow <= 1) or (_ for _ in ()).throw(AssertionError(f"overflow {overflow}px")))
        mpage.screenshot(path=MOBILE_SHOT, full_page=True)
        mctx.close()

        browser.close()

    print(f"\n결과: {len(passes)} 통과 / {len(failures)} 실패")
    print(f"스크린샷: {DESKTOP_SHOT} · {MOBILE_SHOT}")
    if console_errors:
        print("콘솔 오류:")
        for error in console_errors:
            print("  ", error)
    if page_errors:
        print("페이지 오류:")
        for error in page_errors:
            print("  ", error)
    if failed_requests:
        print("실패한 요청:", len(failed_requests))
        for error in failed_requests[:5]:
            print("  ", error)
    if failures or console_errors or page_errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
