"""Cetus app icon: three internally tangent rings on the dark card.

RINGS/CARD come from the Figma master. Small renders get thicker strokes (and
fewer, brighter rings) via opt(), so the mark survives at 16-64px."""
import json, sys
CARD='M800 0H224C100.288 0 0 100.288 0 224V800C0 923.712 100.288 1024 224 1024H800C923.712 1024 1024 923.712 1024 800V224C1024 100.288 923.712 0 800 0Z'
RINGS=[(512.448,512.448,324),(462.817,596.187,226.5),(431.317,650.747,163.5)]
# The whole mark is drawn K× larger than the Figma master, about the card centre.
K=1.2
MARK_T=f'translate(512 512) scale({K}) translate(-512 -512)'
DARK=('#ABA5FF','#847CEB','#5B51D4'); LIGHT=('#D2CEFF','#A39CFF','#7F75F2')
def opt(px):
    if px>=480: return 12,[0,1,2],DARK
    if px>=220: return 14,[0,1,2],DARK
    if px>=110: return 14,[0,1,2],DARK
    if px>=56:  return 24,[0,1,2],LIGHT
    if px>=28:  return 40,[0,2],LIGHT
    return 72,[0,2],LIGHT
def grads(idx,stops,p=''):
    g=''
    for i in idx:
        cx,cy,r=RINGS[i]
        g+=(f'<linearGradient id="{p}r{i}" x1="{cx-r*.7:.1f}" y1="{cy-r*.7:.1f}" x2="{cx+r*.7:.1f}" y2="{cy+r*.7:.1f}" gradientUnits="userSpaceOnUse">'
            f'<stop stop-color="{stops[0]}"/><stop offset="0.48" stop-color="{stops[1]}"/><stop offset="1" stop-color="{stops[2]}"/></linearGradient>')
    return g
def circles(stroke,idx,p=''):
    # stroke is in final canvas px, so undo the group scale.
    return (f'<g transform="{MARK_T}">'
            +''.join(f'<circle cx="{RINGS[i][0]}" cy="{RINGS[i][1]}" r="{RINGS[i][2]}" stroke-width="{stroke/K:g}" stroke="url(#{p}r{i})"/>' for i in idx)
            +'</g>')
BG='<linearGradient id="bg" x1="512" y1="0" x2="512" y2="1024" gradientUnits="userSpaceOnUse"><stop stop-color="#201D30"/><stop offset="1" stop-color="#0A0912"/></linearGradient>'
def tile(stroke,idx,stops,rounded=True,head='<svg width="1024" height="1024" viewBox="0 0 1024 1024" fill="none" xmlns="http://www.w3.org/2000/svg">'):
    body=(f'<path d="{CARD}" fill="url(#bg)"/>' if rounded else '<rect width="1024" height="1024" fill="url(#bg)"/>')+circles(stroke,idx)
    clip=f'<clipPath id="card"><path d="{CARD}"/></clipPath>' if rounded else ''
    ca=' clip-path="url(#card)"' if rounded else ''
    return f'{head}<defs>{BG}{grads(idx,stops)}{clip}</defs><g{ca}>{body}</g></svg>'
def mac(stroke,idx,stops,shadow=True):
    s=0.8046875
    sh=('<filter id="sh" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur in="SourceAlpha" stdDeviation="11"/><feOffset dy="8"/>'
        '<feComponentTransfer><feFuncA type="linear" slope="0.38"/></feComponentTransfer><feMerge><feMergeNode/></feMerge></filter>') if shadow else ''
    shl=f'<path d="{CARD}" transform="translate(100 100) scale({s})" fill="#000" filter="url(#sh)"/>' if shadow else ''
    return (f'<svg width="1024" height="1024" viewBox="0 0 1024 1024" fill="none" xmlns="http://www.w3.org/2000/svg"><defs>{BG}{grads(idx,stops)}{sh}'
            f'<clipPath id="card"><path d="{CARD}"/></clipPath></defs>{shl}<g transform="translate(100 100) scale({s})"><g clip-path="url(#card)">'
            f'<path d="{CARD}" fill="url(#bg)"/>{circles(stroke,idx)}</g></g></svg>')
