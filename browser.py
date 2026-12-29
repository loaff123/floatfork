"""Run the same interaction tests on a staged project subpath and the published site."""
import argparse
import subprocess
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
import sys
import tempfile
from threading import Thread
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect

sys.path.insert(0, str(Path(__file__).resolve().parent))
from release import WEB, ROOT, get


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass


def check(browser,url,w,h,out):
    errors=[]
    seen=set()

    def open_page():
        page=browser.new_page(viewport=dict(width=w,height=h),has_touch=w<=390)
        page.set_default_timeout(10000)
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda m:errors.append(m.text) if m.type in ('warning','error') else None)
        page.on('requestfailed',lambda r:errors.append(r.url) if r.failure!='net::ERR_ABORTED' else None)
        page.on('response',lambda r:seen.add(r.url) if r.ok or r.status==304 else errors.append(str(r.status)))
        return page,page.locator

    page,L=open_page()

    def click(id):
        L('#'+id).click()

    def layout():
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert not errors,errors

    def ready():
        expect(L('#cost')).to_have_text('+2')
        expect(L('#total')).to_have_text('16')
        expect(L('#detail aside')).to_contain_text('B')
        expect(L('#csv')).to_be_enabled()
        expect(L('#choice option')).to_have_count(20)
        layout()

    def download(id):
        # Space out repeated exports to avoid browser burst throttling.
        page.wait_for_timeout(180)
        with page.expect_download() as d:
            L('#'+id).press('Enter') if id=="job" else click(id)
        return d.value.path().read_bytes()

    def verify(plan,path,small=True):
        with tempfile.TemporaryDirectory() as tmp:
            j=Path(tmp)/'input.json'
            f=Path(tmp)/'report.json'
            j.write_bytes(download('job'))
            f.write_bytes(download('report'))
            data=json.loads(f.read_bytes())
            assert data['job']==json.loads(j.read_bytes()) and data['plan']==plan
            assert data['path']==[ord(x)-65 for x in path]
            def cli(*args):
                return subprocess.check_output(['node','cli.mjs',*args],cwd=ROOT)
            assert cli('verify',j,f)==b'Verified\n'
            if any(data['left']):
                raw=download('csv')
                assert raw==cli('csv',j,str(plan+1),path)
                assert len(raw.splitlines())==sum(n>0 for n in data['left'])+1
            if small:
                from reference import choose
                for t,opt in enumerate(data['next']):
                    if opt:
                        assert choose(data['job'],data['drawer'],data['left'],t)==opt['pay']
            total=sum(a*b for a,b in zip(data['job']['denoms'],data['drawer']))
            assert int(L('#total').inner_text())==total

    page.goto(url,wait_until='networkidle')
    ready()
    for lang in ('en','zh'):
        if w<=390:
            L('h1').tap()
        page.mouse.move(1,1)
        page.wait_for_timeout(250)
        page.evaluate('window.scrollTo(0,0)')
        page.screenshot(path=out/f'{lang}-{w}.png',full_page=True)
        if lang=='en':
            if w<=390:
                L('#lang').tap()
            else:
                L('#lang').press('Enter')
            expect(L('h1')).to_have_text('开摊找零演练')
            layout()
    click('help')
    expect(L('#guide')).to_be_visible()
    page.keyboard.press('Escape')
    click('lang')
    verify(0,'')
    L('#serve').press('Enter')
    expect(L('#total')).to_have_text('20')
    expect(L('#row0')).to_be_disabled()
    L('#row2').press('Enter')
    expect(L('#serve')).to_contain_text('C')
    click('serve')
    verify(0,'AC')
    checkpoint=download('report')
    click('reset')
    L('#file').set_input_files(ROOT/'evidence/damaged.json')
    expect(L('#restored')).to_contain_text('Cannot restore')
    ready()
    L('#file').set_input_files({'name':'plan.json','mimeType':'application/json','buffer':checkpoint})
    expect(L('#restored')).to_contain_text('restored')
    verify(0,'AC')
    click('undo')
    expect(L('#serve')).to_contain_text('C')
    click('restart')
    ready()
    L('#choice').select_option('1')
    if w<=390:
        L('#row4').tap()
    else:
        click('row4')
    click('serve')
    verify(1,'E')
    for _ in range(4):
        click('serve')
    expect(L('#detail')).to_contain_text('All customers served')
    expect(L('#csv')).to_be_disabled()
    verify(1,'EABCD')
    click('edit')
    L('#data').fill('4,10,1\n4,10,1')
    click('apply')
    expect(L('#invalid')).to_contain_text('identical')
    L('#denoms').fill('2,5')
    L('#stock').fill('')
    L('#data').fill('4,5,1')
    click('apply')
    expect(L('#invalid')).to_contain_text('impossible')
    L('#data').fill('5,5,1')
    click('apply')
    expect(L('#detail')).to_contain_text('Exact payment')
    verify(0,'')
    click('edit')
    bench=json.loads((ROOT/'evidence/benchmark.json').read_bytes())
    for job in (bench['refused'],bench['stress']['job']):
        L('#denoms').fill(','.join(map(str,job['denoms'])))
        L('#stock').fill('')
        def tender(row):
            return '+'.join(map(str,row)) if isinstance(row,list) else str(row)
        L('#data').fill('\n'.join(f'{p},{tender(c)},{n}' for p,c,n in job['sales']))
        click('apply')
        if job==bench['refused']:
            expect(L('#invalid')).to_contain_text('Search limit')
    expect(L('#progress')).to_contain_text('12')
    verify(0,'',False)
    layout()
    click('reset')
    ready()
    page.reload(wait_until='networkidle')
    ready()
    assert all(url+f in seen for f in WEB if f not in ('.nojekyll','LICENSE','index.html'))
    assert all(u.startswith(url) for u in seen),seen
    assert not errors,errors
    page.close()
    print("PASS",w,h,"EN ZH, scenario change, restore, keyboard, CSV, report, invalid, maximum size, reload, console",flush=True)


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('output',type=Path)
    ap.add_argument('--live',action='store_true')
    args=ap.parse_args()
    args.output.mkdir(parents=True,exist_ok=False)
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
        if args.live:
            url='https://loaff123.github.io/floatfork/'
        else:
            stage=Path(temp)/'floatfork'
            stage.mkdir()
            for f in WEB:
                (stage/f).parent.mkdir(exist_ok=True,parents=True)
                shutil.copyfile(ROOT/f,stage/f)
            srv=ThreadingHTTPServer(('127.0.0.1',0),lambda *a:Quiet(*a,directory=temp))
            Thread(target=srv.serve_forever,daemon=True).start()
            url=f'http://127.0.0.1:{srv.server_port}/floatfork/'
        for f in WEB:
            if f!='.nojekyll':
                with urlopen(url+('' if f=='index.html' else f),timeout=25) as r:
                    assert r.read()==get(f),f
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
        if not args.live:
            p=browser.new_page()
            p.route('**/examples/stall.json',lambda route:route.fulfill(status=200,body='broken'))
            p.goto(url)
            expect(p.locator("#error")).to_contain_text("Example unavailable")
            expect(p.locator('#reset')).to_be_disabled()

            p.unroute('**/examples/stall.json')
            p.reload()
            expect(p.locator('#total')).to_contain_text("16")
            p.close()
        print(url,browser.version,flush=True)
        for w,h in [(1366,900),(390,844),(320,720),(768,1024)]:
            check(browser,url,w,h,args.output)
        browser.close()
        if not args.live:
            srv.shutdown()
            srv.server_close()


if __name__=='__main__':
    main()
