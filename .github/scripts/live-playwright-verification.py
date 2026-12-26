import asyncio
import json
from pathlib import Path
from playwright.async_api import async_playwright

BASE = "https://adopt.petcenterco.com"
ROUTES = [
    ("Birds", "/pets/birds/"),
    ("Dogs", "/pets/dogs/"),
    ("Cats", "/pets/cats/"),
    ("Reptiles", "/pets/reptiles/"),
    ("Small Mammals", "/pets/small-mammals/"),
    ("Livestocks", "/pets/livestocks/"),
    ("Aquariums", "/pets/aquariums/"),
    ("Find Your Match", "/pets/quiz/"),
    ("Services", "/services/"),
]
EXPECTED_PET_LINKS = [
    "/pets/dogs/", "/pets/cats/", "/pets/birds/", "/pets/reptiles/",
    "/pets/small-mammals/", "/pets/livestocks/", "/pets/aquariums/", "/pets/quiz/",
]
LEAK_STRINGS = [
    "not inside this li",
    "0x0 box",
    "confirmed via Playwright rendering",
]

async def inspect_view(page):
    return await page.evaluate("""() => {
      const header = document.querySelector('header#pcHeader');
      const footer = document.querySelector('footer.pc-footer');
      const menu = document.querySelector('nav#pcMobileMenu');
      const panel = document.querySelector('#pcNotifyStubPanel');
      const visibleText = (document.body?.innerText || '').toLowerCase();
      return {
        headerCount: document.querySelectorAll('header#pcHeader').length,
        footerCount: document.querySelectorAll('footer.pc-footer').length,
        mobileMenuCount: document.querySelectorAll('nav#pcMobileMenu').length,
        notifyPanelCount: document.querySelectorAll('#pcNotifyStubPanel').length,
        panelInsideHeader: !!(header && panel && header.contains(panel)),
        headerHTML: header?.outerHTML || null,
        footerHTML: footer?.outerHTML || null,
        leakMatches: [
          'not inside this li', '0x0 box', 'confirmed via playwright rendering'
        ].filter(term => visibleText.includes(term)),
        hamburgerCount: document.querySelectorAll('#pcHamburger').length,
        mobileMenuDisplay: menu ? getComputedStyle(menu).display : null,
      };
    }""")

async def main():
    report = {
        "tool": "GitHub Actions hosted Ubuntu + Python Playwright + headless Chromium",
        "base": BASE,
        "checks": [],
        "failures": [],
    }
    baselines = {}
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        for name, path in ROUTES:
            row = {
                "name": name, "path": path, "url": BASE + path,
                "desktop": {}, "mobile": {}, "pageErrors": [],
                "consoleErrors": [], "failedRequests": [],
            }
            page = await browser.new_page(viewport={"width": 1365, "height": 900})
            page.on("pageerror", lambda error, target=row: target["pageErrors"].append(str(error)))
            page.on("console", lambda msg, target=row:
                    target["consoleErrors"].append(msg.text) if msg.type == "error" else None)
            page.on("requestfailed", lambda req, target=row:
                    target["failedRequests"].append({"url": req.url, "failure": req.failure}))
            try:
                response = await page.goto(BASE + path, wait_until="domcontentloaded", timeout=60000)
                try:
                    await page.wait_for_load_state("networkidle", timeout=15000)
                except Exception:
                    pass
                await page.wait_for_timeout(700)
                row["httpStatus"] = response.status if response else None
                row["resolvedUrl"] = page.url
                row["title"] = await page.title()

                desktop = await inspect_view(page)
                if name == "Birds":
                    baselines["desktop_header"] = desktop["headerHTML"]
                    baselines["desktop_footer"] = desktop["footerHTML"]
                desktop["headerMatchesBirds"] = desktop["headerHTML"] == baselines.get("desktop_header")
                desktop["footerMatchesBirds"] = desktop["footerHTML"] == baselines.get("desktop_footer")
                desktop.pop("headerHTML", None)
                desktop.pop("footerHTML", None)
                row["desktop"] = desktop

                await page.set_viewport_size({"width": 375, "height": 812})
                await page.wait_for_timeout(400)
                mobile = await inspect_view(page)
                if name == "Birds":
                    baselines["mobile_header"] = mobile["headerHTML"]
                    baselines["mobile_footer"] = mobile["footerHTML"]
                mobile["headerMatchesBirds"] = mobile["headerHTML"] == baselines.get("mobile_header")
                mobile["footerMatchesBirds"] = mobile["footerHTML"] == baselines.get("mobile_footer")
                mobile.pop("headerHTML", None)
                mobile.pop("footerHTML", None)

                button = page.locator("#pcHamburger")
                if await button.count() == 1:
                    await button.click(timeout=8000)
                    await page.wait_for_timeout(500)
                    menu_state = await page.evaluate("""() => {
                      const menu = document.querySelector('#pcMobileMenu');
                      const style = menu ? getComputedStyle(menu) : null;
                      const links = menu ? [...menu.querySelectorAll('a')].map(a => a.getAttribute('href')) : [];
                      return {
                        visible: !!(menu && style && style.display !== 'none' &&
                          style.visibility !== 'hidden' && menu.getBoundingClientRect().height > 0),
                        display: style?.display || null,
                        height: menu?.getBoundingClientRect().height || 0,
                        links
                      };
                    }""")
                    menu_state["expectedPetLinksPresent"] = all(
                        link in menu_state["links"] for link in EXPECTED_PET_LINKS
                    )
                    mobile["hamburgerTest"] = menu_state
                    try:
                        await button.click(timeout=4000)
                    except Exception:
                        pass
                else:
                    mobile["hamburgerTest"] = {
                        "error": "Expected exactly one #pcHamburger",
                        "count": await button.count(),
                    }
                row["mobile"] = mobile

                row["desktopPass"] = (
                    row["httpStatus"] == 200
                    and desktop["headerCount"] == 1
                    and desktop["footerCount"] == 1
                    and desktop["headerMatchesBirds"]
                    and desktop["footerMatchesBirds"]
                    and not desktop["leakMatches"]
                )
                row["mobilePass"] = (
                    row["httpStatus"] == 200
                    and mobile["headerCount"] == 1
                    and mobile["footerCount"] == 1
                    and mobile["mobileMenuCount"] == 1
                    and mobile["headerMatchesBirds"]
                    and mobile["footerMatchesBirds"]
                    and not mobile["leakMatches"]
                    and mobile["hamburgerTest"].get("visible") is True
                    and mobile["hamburgerTest"].get("expectedPetLinksPresent") is True
                )
                if name == "Services":
                    row["servicesSpecificPass"] = (
                        desktop["headerCount"] == 1
                        and desktop["mobileMenuCount"] == 1
                        and desktop["notifyPanelCount"] == 1
                        and desktop["panelInsideHeader"]
                        and mobile["headerCount"] == 1
                        and mobile["mobileMenuCount"] == 1
                        and mobile["notifyPanelCount"] == 1
                        and mobile["panelInsideHeader"]
                    )
                if not row["desktopPass"] or not row["mobilePass"] or (
                    name == "Services" and not row.get("servicesSpecificPass", False)
                ):
                    report["failures"].append(name)
            except Exception as error:
                row["navigationOrTestError"] = str(error)
                report["failures"].append(name)
            report["checks"].append(row)
            await page.close()
        await browser.close()

    report["summary"] = {
        "routesTested": len(report["checks"]),
        "desktopPassed": sum(1 for row in report["checks"] if row.get("desktopPass")),
        "mobilePassed": sum(1 for row in report["checks"] if row.get("mobilePass")),
        "servicesSpecificPassed": next(
            (row.get("servicesSpecificPass") for row in report["checks"] if row["name"] == "Services"),
            False,
        ),
        "failedRoutes": report["failures"],
    }
    Path("live-playwright-report.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))
    if report["failures"]:
        raise SystemExit(1)

asyncio.run(main())
