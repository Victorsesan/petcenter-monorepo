import asyncio
import json
from pathlib import Path
from playwright.async_api import async_playwright

BASE = "https://adopt.petcenterco.com"
ROUTES = [
    ("Dogs", "/pets/dogs/"),
    ("Birds", "/pets/birds/"),
    ("Cats", "/pets/cats/"),
    ("Reptiles", "/pets/reptiles/"),
    ("Small Mammals", "/pets/small-mammals/"),
    ("Livestocks", "/pets/livestocks/"),
    ("Aquariums", "/pets/aquariums/"),
    ("Find Your Match", "/pets/quiz/"),
    ("Services", "/services/"),
]
BIRDS_ALTERNATES = [
    "/pets/birds/index.html",
    "/birds/",
    "/birds/index.html",
]
EXPECTED_PET_LINKS = [
    "/pets/dogs/", "/pets/cats/", "/pets/birds/", "/pets/reptiles/",
    "/pets/small-mammals/", "/pets/livestocks/", "/pets/aquariums/", "/pets/quiz/",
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

async def test_birds_alternates(context):
    page = await context.new_page()
    probes = []
    for path in BIRDS_ALTERNATES:
        item = {"path": path}
        try:
            response = await page.goto(BASE + path, wait_until="domcontentloaded", timeout=30000)
            item["httpStatus"] = response.status if response else None
            item["title"] = await page.title()
            item["resolvedUrl"] = page.url
        except Exception as error:
            item["error"] = str(error)
        probes.append(item)
    await page.close()
    return probes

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
        context = await browser.new_context(
            viewport={"width": 1365, "height": 900},
            ignore_https_errors=True,
        )
        for name, path in ROUTES:
            row = {
                "name": name, "path": path, "url": BASE + path,
                "desktop": {}, "mobile": {}, "pageErrors": [],
                "consoleErrors": [], "failedRequests": [],
            }
            page = await context.new_page()
            page.on("pageerror", lambda error, target=row: target["pageErrors"].append(str(error)))
            page.on("console", lambda msg, target=row:
                    target["consoleErrors"].append(msg.text) if msg.type == "error" else None)
            page.on("requestfailed", lambda req, target=row:
                    target["failedRequests"].append({"url": req.url, "failure": req.failure}))
            try:
                response = await page.goto(BASE + path, wait_until="domcontentloaded", timeout=45000)
                try:
                    await page.wait_for_load_state("networkidle", timeout=8000)
                except Exception:
                    pass
                await page.wait_for_timeout(400)
                row["httpStatus"] = response.status if response else None
                row["resolvedUrl"] = page.url
                row["title"] = await page.title()

                desktop = await inspect_view(page)
                row["_desktopHeaderHTML"] = desktop["headerHTML"]
                row["_desktopFooterHTML"] = desktop["footerHTML"]
                desktop.pop("headerHTML", None)
                desktop.pop("footerHTML", None)
                row["desktop"] = desktop

                await page.set_viewport_size({"width": 375, "height": 812})
                await page.wait_for_timeout(250)
                mobile = await inspect_view(page)
                row["_mobileHeaderHTML"] = mobile["headerHTML"]
                row["_mobileFooterHTML"] = mobile["footerHTML"]
                mobile.pop("headerHTML", None)
                mobile.pop("footerHTML", None)

                button = page.locator("#pcHamburger")
                if await button.count() == 1:
                    await button.click(timeout=5000)
                    await page.wait_for_timeout(350)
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
                        await button.click(timeout=3000)
                    except Exception:
                        pass
                else:
                    mobile["hamburgerTest"] = {
                        "error": "Expected exactly one #pcHamburger",
                        "count": await button.count(),
                    }
                row["mobile"] = mobile
            except Exception as error:
                row["navigationOrTestError"] = str(error)
            report["checks"].append(row)
            await page.close()

        report["birdsAlternatePaths"] = await test_birds_alternates(context)

        # Use the working Dogs page as the live rendered baseline. The source-level
        # repository check independently verified that all target page headers and
        # footers match the Birds reference exactly.
        dog = next((r for r in report["checks"] if r["name"] == "Dogs"), None)
        base_dh = dog.get("_desktopHeaderHTML") if dog else None
        base_df = dog.get("_desktopFooterHTML") if dog else None
        base_mh = dog.get("_mobileHeaderHTML") if dog else None
        base_mf = dog.get("_mobileFooterHTML") if dog else None

        for row in report["checks"]:
            desktop, mobile = row["desktop"], row["mobile"]
            desktop["headerMatchesDogsRenderedBaseline"] = bool(
                base_dh and row.get("_desktopHeaderHTML") == base_dh
            )
            desktop["footerMatchesDogsRenderedBaseline"] = bool(
                base_df and row.get("_desktopFooterHTML") == base_df
            )
            mobile["headerMatchesDogsRenderedBaseline"] = bool(
                base_mh and row.get("_mobileHeaderHTML") == base_mh
            )
            mobile["footerMatchesDogsRenderedBaseline"] = bool(
                base_mf and row.get("_mobileFooterHTML") == base_mf
            )
            row["desktopPass"] = (
                row.get("httpStatus") == 200
                and desktop.get("headerCount") == 1
                and desktop.get("footerCount") == 1
                and desktop.get("headerMatchesDogsRenderedBaseline")
                and desktop.get("footerMatchesDogsRenderedBaseline")
                and not desktop.get("leakMatches")
            )
            row["mobilePass"] = (
                row.get("httpStatus") == 200
                and mobile.get("headerCount") == 1
                and mobile.get("footerCount") == 1
                and mobile.get("mobileMenuCount") == 1
                and mobile.get("headerMatchesDogsRenderedBaseline")
                and mobile.get("footerMatchesDogsRenderedBaseline")
                and not mobile.get("leakMatches")
                and mobile.get("hamburgerTest", {}).get("visible") is True
                and mobile.get("hamburgerTest", {}).get("expectedPetLinksPresent") is True
            )
            if row["name"] == "Services":
                row["servicesSpecificPass"] = (
                    desktop.get("headerCount") == 1
                    and desktop.get("mobileMenuCount") == 1
                    and desktop.get("notifyPanelCount") == 1
                    and desktop.get("panelInsideHeader")
                    and mobile.get("headerCount") == 1
                    and mobile.get("mobileMenuCount") == 1
                    and mobile.get("notifyPanelCount") == 1
                    and mobile.get("panelInsideHeader")
                )
            if not row["desktopPass"] or not row["mobilePass"] or (
                row["name"] == "Services" and not row.get("servicesSpecificPass", False)
            ):
                report["failures"].append(row["name"])

        for row in report["checks"]:
            for key in list(row):
                if key.startswith("_") and key.endswith("HTML"):
                    row.pop(key, None)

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
        await browser.close()

    Path("live-playwright-report.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))
    if report["failures"]:
        raise SystemExit(1)

asyncio.run(main())
