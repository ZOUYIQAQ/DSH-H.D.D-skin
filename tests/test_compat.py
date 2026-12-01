import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

PLUGIN = Path(__file__).resolve().parents[1] / 'lib' / 'client.js'
HTML = '''<html><body data-ds-dark-theme><div id="root"><div class="PIRFFq_frame"><aside><div class="hjANda_root"><span class="hjANda_anchor"><button class="hjANda_trigger"><span class="hjANda_avatar"><img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E"></span><span class="hjANda_label">本地用户</span></button></span></div></aside><main class="PIRFFq_centerCol"><section class="kiGsTW_root"><div class="_8tPydW_root"><div class="_8tPydW_headline"><span class="_8tPydW_fishHitbox">原始图标</span><span class="_8tPydW_titleGroup">探索未至之境</span></div><div class="kiGsTW_heroWorkspaceRow"></div><div data-composer-card="true" style="width:650px;height:110px;position:absolute;left:400px;top:400px"><button class="JZLxKW_add">+</button><button class="JZLxKW_primary">发送</button></div></div></section></main></div></div></body></html>'''
TABS = """<style>.kiGsTW_tabs{display:flex;gap:20px}.kiGsTW_viewTabs{display:flex;gap:32px}.kiGsTW_tab{box-sizing:border-box;min-height:35px;margin:-10px -10px 0;padding:10px;font-size:13px;line-height:16px}</style><div class="kiGsTW_tabs"><div class="kiGsTW_viewTabs"><button class="kiGsTW_tab kiGsTW_tabActive">对话</button><button class="kiGsTW_tab">轨迹</button><button class="kiGsTW_tab">IG5 逆向工作台</button></div><span class="kiGsTW_viewsMoreAnchor">⋯</span></div>"""
HTML = HTML.replace('<section class="kiGsTW_root">', '<section class="kiGsTW_root">' + TABS)
SETUP = '''() => {
  localStorage.setItem('fairy-skin:settings',JSON.stringify({skin:true,texture:true,card:true,avatarPreset:'p01'}));
  const react = {createElement:()=>null,useEffect:()=>{},useState:()=>[null,()=>{}]};
  window.__ModuleLoader__={load:({factory})=>{window.plugin=factory(()=>react)}};
}'''


def test_compat(legacy=False):
    """在真实浏览器中验证新版组件的球体、角色卡、头像和按钮。"""
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, executable_path=os.environ.get('FAIRY_TEST_BROWSER'))
        page = browser.new_page(viewport={'width':1400,'height':900})
        html = HTML
        replacements = {'PIRFFq':'mP3x-q','kiGsTW':'an3WzG','_8tPydW':'WOwLGG','hjANda':'_5Qcc8a','JZLxKW':'GRgSLq'}
        if legacy:
            for current, previous in replacements.items():
                html = html.replace(current + '_', previous + '_')
        page.route('**/*', lambda route: route.fulfill(body=html, content_type='text/html') if route.request.url == 'http://fairy.test/' else route.abort())
        page.goto('http://fairy.test/')
        page.evaluate(SETUP)
        page.add_script_tag(content=PLUGIN.read_text())
        page.evaluate('''() => window.plugin.apply({slots:{inject:(key,fn)=>fn(),register:()=>{}},get:()=>null,effect:()=>{}})''')
        page.wait_for_timeout(800)
        probe = '''() => ({
          球体已挂载:document.documentElement.getAttribute('data-fairy-hero')==='on',
          英文标题宽度:document.querySelector('.fairy-hero-en').getBoundingClientRect().width,
          球体可见:getComputedStyle(document.querySelector('.fairy-hero')).display!=='none',
          原标题已隐藏:getComputedStyle(document.querySelector('._8tPydW_titleGroup')).visibility==='hidden',
          角色卡高度:getComputedStyle(document.querySelector('.hjANda_trigger')).height,
          头像背景:getComputedStyle(document.querySelector('.hjANda_avatar')).backgroundImage.startsWith('url('),
          头像高度:getComputedStyle(document.querySelector('.hjANda_avatar')).height,
          发送按钮描边:getComputedStyle(document.querySelector('.JZLxKW_primary')).borderTopWidth,
          页签尺寸:[...document.querySelectorAll('.kiGsTW_tab')].map(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,height:r.height}}),
          主区域透明:getComputedStyle(document.querySelector('.PIRFFq_centerCol')).backgroundColor==='rgba(0, 0, 0, 0)'
        })'''
        if legacy:
            for current, previous in replacements.items():
                probe = probe.replace(current + '_', previous + '_')
        result = page.evaluate(probe)
        print('旧版组件' if legacy else '新版组件')
        print(json.dumps(result,ensure_ascii=False,indent=2))
        empty_selector = '.WOwLGG_root' if legacy else '._8tPydW_root'
        page.locator(empty_selector).evaluate('(el) => el.remove()')
        page.wait_for_function("!document.documentElement.hasAttribute('data-fairy-hero')")
        assert page.locator('.fairy-hero').evaluate('(el) => getComputedStyle(el).display') == 'none', '离开空会话页后球体仍显示'
        browser.close()
        assert result['球体已挂载'] and result['球体可见'] and result['原标题已隐藏'], '空会话页未匹配新版组件'
        assert result['角色卡高度']=='66px' and result['头像背景'] and result['头像高度']=='42px', '角色卡或头像未匹配新版组件'
        tabs = result['页签尺寸']
        assert len(tabs) == 3 and all(tabs[i]['right'] + 1 <= tabs[i+1]['left'] for i in range(2)), '页签互相重叠'
        assert all(tab['height'] == 22 for tab in tabs), '页签高度越出胶囊外框'
        assert result['英文标题宽度'] <= 780, '英文影子标题溢出窗口'
        assert result['发送按钮描边']=='3px' and result['主区域透明'], '输入框或背景未匹配新版组件'

if __name__ == '__main__':
    test_compat()
    test_compat(legacy=True)
