import asyncio, json
from pathlib import Path
from playwright.async_api import async_playwright

BASE="https://adopt.petcenterco.com"
ROUTES=[("Dogs","/pets/dogs/"),("Cats","/pets/cats/"),("Birds","/pets/birds/")]

def first_diff(a,b):
    if a is None or b is None:
        return {"firstDifference":None,"lenA":len(a or ""),"lenB":len(b or ""),"aMissing":a is None,"bMissing":b is None}
    n=min(len(a),len(b))
    i=0
    while i<n and a[i]==b[i]: i+=1
    if i==n and len(a)==len(b): return {"identical":True,"lenA":len(a),"lenB":len(b)}
    return {
        "identical":False,"firstDifference":i,"lenA":len(a),"lenB":len(b),
        "aSnippet":a[max(0,i-180):i+320],
        "bSnippet":b[max(0,i-180):i+320],
    }

async def main():
    result={"tool":"GitHub Actions Playwright Chromium headless","base":BASE,"pages":{}}
    async with async_playwright() as p:
      browser=await p.chromium.launch(headless=True)
      context=await browser.new_context(viewport={"width":1365,"height":900},ignore_https_errors=True)
      html={}
      for name,path in ROUTES:
        page=await context.new_page()
        errors=[]
        page.on("pageerror",lambda e,arr=errors:arr.append(str(e)))
        response=await page.goto(BASE+path,wait_until="domcontentloaded",timeout=45000)
        try: await page.wait_for_load_state("networkidle",timeout=5000)
        except Exception: pass
        await page.wait_for_timeout(300)
        data=await page.evaluate("""() => {
          const h=document.querySelector('header#pcHeader');
          const f=document.querySelector('footer.pc-footer');
          return {
            title:document.title,
            header:h?.outerHTML||null,
            footer:f?.outerHTML||null,
            headerChildren:[...(h?.children||[])].map(x=>({tag:x.tagName,id:x.id,cls:x.className,text:(x.innerText||'').slice(0,100)})),
            notifyPanel:h?.querySelector('#pcNotifyStubPanel')?.outerHTML||null,
            hamburgerExpanded:document.querySelector('#pcHamburger')?.getAttribute('aria-expanded')||null,
            menuExpanded:[...document.querySelectorAll('.pc-nav-dropdown__trigger')].map(x=>x.getAttribute('aria-expanded')),
            bodyClass:document.body.className
          };
        }""")
        result["pages"][name]={"path":path,"status":response.status if response else None,"errors":errors,
          "headerChildren":data["headerChildren"],"notifyPanel":data["notifyPanel"],
          "hamburgerExpanded":data["hamburgerExpanded"],"menuExpanded":data["menuExpanded"],
          "bodyClass":data["bodyClass"]}
        html[name]={"header":data["header"],"footer":data["footer"]}
        await page.close()
      result["diffs"]={
        "catsHeaderVsDogs":first_diff(html.get("Cats",{}).get("header"),html.get("Dogs",{}).get("header")),
        "catsFooterVsDogs":first_diff(html.get("Cats",{}).get("footer"),html.get("Dogs",{}).get("footer")),
        "birdsHeaderVsDogs":first_diff(html.get("Birds",{}).get("header"),html.get("Dogs",{}).get("header")),
        "birdsFooterVsDogs":first_diff(html.get("Birds",{}).get("footer"),html.get("Dogs",{}).get("footer")),
      }
      await browser.close()
    Path("live-playwright-diagnostic.json").write_text(json.dumps(result,indent=2))
    print(json.dumps(result,indent=2))

asyncio.run(main())
