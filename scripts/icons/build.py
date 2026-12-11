"""Write every icon SVG plus a raster job list into the output dir (argv[1]).

Run via scripts/make-icons.sh, which rasterizes the jobs and installs the
results into the repo."""
import os, sys, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import icons as I
O=sys.argv[1]; os.makedirs(O,exist_ok=True)
jobs=[]  # (svgfile, px, pngfile)
def w(name,svg): open(f'{O}/{name}','w').write(svg); return f'{O}/{name}'
# macOS iconset (body ~80% of canvas)
for base in (16,32,128,256,512):
    for sc in (1,2):
        px=base*sc; st,idx,pal=I.opt(px*0.805)
        f=w(f'mac-{px}.svg',I.mac(st,idx,pal)); name=f'icon_{base}x{base}{"@2x" if sc==2 else ""}.png'
        jobs.append((f,px,f'iconset/{name}'))
for px in (16,24,32,48,64,128,256):
    st,idx,pal=I.opt(px*0.805); jobs.append((w(f'mac-ico-{px}.svg',I.mac(st,idx,pal)),px,f'ico/{px}.png'))
jobs.append((f'{O}/mac-512.svg',512,'backend-icon.png'))
st,idx,pal=I.opt(512); jobs.append((w('app-icon.svg',I.tile(st,idx,pal)),512,'src-app-icon.png'))
st,idx,pal=I.opt(154); jobs.append((w('logo-noshadow.svg',I.mac(st,idx,pal,shadow=False)),1024,'docs-logo.png'))
jobs.append((w('ios-appicon.svg',I.tile(20,[0,1,2],I.DARK,rounded=False)),1024,'ios-icon-1024.png'))
jobs.append((w('ios-logo.svg',I.tile(16,[0,1,2],I.DARK,rounded=False)),256,'ios-logo.png'))
json.dump(jobs,open(f'{O}/jobs.json','w'))
# vector deliverables
st,idx,pal=I.opt(32)
w('brand-cetus.svg',I.tile(st,idx,pal,head='<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 1024 1024" fill="none" style="flex:none;line-height:1"><title>Cetus</title>'))
w('remote-icon.svg',I.tile(12,[0,1,2],I.DARK))
# Icon Composer mark layer: rings as filled even-odd paths (no strokes)
def ring_path(cx,cy,r,t):
    a,b=r+t/2,r-t/2
    c=lambda R:f'M{cx-R:.3f} {cy:.3f}a{R:.3f} {R:.3f} 0 1 0 {2*R:.3f} 0a{R:.3f} {R:.3f} 0 1 0 {-2*R:.3f} 0Z'
    return c(a)+c(b)
mark='<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><defs>'+I.grads([0,1,2],I.DARK)+'</defs>'
mark+=f'<g transform="{I.MARK_T}">'+''.join(f'<path fill-rule="evenodd" fill="url(#r{i})" d="{ring_path(*I.RINGS[i],20/I.K)}"/>' for i in range(3))+'</g></svg>'
w('cetus-mark.svg',mark)
# website demo outline glyph
ol=('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" fill="none"><defs><linearGradient id="fade" x1="512" y1="188" x2="512" y2="837" gradientUnits="userSpaceOnUse">'
    '<stop stop-color="#827be6"/><stop offset=".55" stop-color="#827be6" stop-opacity=".62"/><stop offset="1" stop-color="#827be6" stop-opacity=".2"/></linearGradient></defs>'
    +''.join(f'<circle cx="{cx}" cy="{cy}" r="{r}" stroke="url(#fade)" stroke-width="2"/>' for cx,cy,r in I.RINGS)+'</svg>')
w('cetus-outline.svg',ol)
