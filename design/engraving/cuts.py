"""A set of cuts shared by the printer's marks, the Dock and the illustrated site.

Coordinate space is the drawing, never the Goo world. The plan gives the brush
an ink and somewhere to touch. Its geometry doubles as the vector master for
the very small optical sizes.
"""
from math import cos, sin, pi, tau, radians, ceil, sqrt
from random import Random
from pathlib import Path
from shapely.geometry import box, Polygon, LineString, Point
from shapely.affinity import scale, rotate, translate
from shapely.ops import unary_union as union
from xml.sax.saxutils import escape

PAPER='paper'
DARK='ink'
GOLD='amber'
LIGHT='reed'

def disk(x,y,rx,ry=None,n=45):
    return scale(Point(x,y).buffer(1,quad_segs=n),rx,ry if ry is not None else rx,origin=(x,y))

def oval(x,y,r,q=None,a=0,b=360,n=90):
    q=r if q is None else q
    return [(x+r*cos(radians(a+(b-a)*j/n)), y+q*sin(radians(a+(b-a)*j/n))) for j in range(n+1)]

def line(p,w,cap='round',joint='round'):
    if not hasattr(p, 'geom_type'):
        p = LineString(p)
    return p.buffer(w/2,quad_segs=5,cap_style=cap,join_style=joint)

def polygon(*p):
    return Polygon(p).buffer(0)

def curve(*p,n=40):
    def at(t):
        q=p
        while len(q)>1:
            q=[(x+(u-x)*t,y+(v-y)*t) for (x,y),(u,v) in zip(q,q[1:])]
        return q[0]
    return [at(j/n) for j in range(n+1)]

def path(start,*segments,n=34):
    """One contour. Endpoints are pairs, controls and end are flat tuples."""
    out=[start]
    for s in segments:
        if len(s)==2:
            out.append(s)
        else:
            out.extend(curve(out[-1],*zip(s[::2],s[1::2]),n=n)[1:])
    return out

def silhouette(*curves):
    return polygon(*path(*curves))

def mirror(shape,x=512):
    return scale(shape,-1,1,origin=(x,0))

def both(shape,x=512):
    return shape.union(mirror(shape,x))

def move(shape,x,y,k=1,sy=None):
    return translate(scale(shape,k,k if sy is None else sy,origin=(0,0)),x,y)

def roundrect(x,y,w,h,r):
    return box(x+r,y+r,x+w-r,y+h-r).buffer(r,quad_segs=32)

def star(x,y,r,q=None,pts=4,inner=.24,a=0):
    if q is None: q=r
    t=radians(a)
    return polygon(*[(x+r*cos(t+i*pi/pts)*(inner if i%2 else 1), y+q*sin(t+i*pi/pts)*(inner if i%2 else 1)) for i in range(pts*2)])

def ring(x,y,outer,inner):
    return disk(x,y,outer).difference(disk(x,y,inner))

def sliver(x,y,x1,y1,w):
    a=x1-x
    b=y1-y
    d=max(.001,(a*a+b*b)**.5)
    return polygon((x+b*w/d/2,y-a*w/d/2),(x1,y1),(x-b*w/d/2,y+a*w/d/2))

def lamp(shape,rim=1.2,dx=1.6,dy=2):
    """A dark thing at night: a hairline all round, fuller where the light meets it."""
    return shape.buffer(rim/2).difference(shape.buffer(-rim/2).intersection(translate(shape,dx,dy)))

class Print:
    def __init__(self,w,h,seed=2012):
        self.layers=[]
        self.width=w
        self.height=h
        self.field=box(0,0,w,h)
        self.rng=Random(seed)
        self.mask=self.field

    def add(self,ink,shape,mask=None):
        if shape.is_empty:return
        if mask is not None:
            shape=shape.intersection(mask)
        if self.mask is not self.field:
            shape=shape.intersection(self.mask)
        if not shape.is_empty and shape.area>0:
            self.layers.append((ink,shape))

    def stroke(self,ink,p,w,mask=None,cap='round',joint='round'):
        self.add(ink,line(p,w,cap,joint),mask)

    def rim(self,ink,shape,w,mask=None):
        self.stroke(ink,shape.boundary,w,mask)

    def hatch(self,ink,shape,angle=0,step=8,width=2,jitter=.1):
        if shape.is_empty:return
        a=radians(angle)
        c=cos(a)
        s=sin(a)
        left,y,right,bottom=rotate(shape,-angle,origin=(0,0)).bounds
        left-=3
        right+=3
        y+=step*.5
        while y<bottom:
            v=y+self.rng.uniform(-jitter,jitter)
            self.stroke(ink,[(c*left-s*v,s*left+c*v),(c*right-s*y,s*right+c*y)],width*self.rng.uniform(.96,1.04),shape)
            y+=step

    def rays(self,ink,clip,cx,cy,inner,outer,n=96,w=2,start=0,end=360,vary=0, taper=0):
        for j in range(n):
            a=radians(start+(end-start)*j/n)
            u,v=cos(a),sin(a)
            r=inner+self.rng.uniform(0,vary)
            points=(cx+r*u,cy+r*v,cx+outer*u,cy+outer*v)
            if taper:
                self.add(ink,sliver(*points,w),clip)
            else:
                self.stroke(ink,[points[:2],points[2:]],w,clip)

    def compose(self,other,x=0,y=0,k=1,clip=None,rename=None,sy=None):
        for name,shape in other.layers:
            self.add((rename or {}).get(name,name),move(shape,x,y,k,sy),clip)

    def svg(self,palette,clip=0,precision=.34):
        """Compact proof of the cutting plan in sampled ink colours."""
        def f(n):
            return str(round(n,1)).removesuffix('.0')
        def coords(ring):
            pts=list(ring.coords)[:-1]
            return ('M'+' '.join(f(x)+' '+f(y) for x,y in pts)+'Z') if len(pts)>=3 else ''
        def d(s):
            if s.geom_type=='Polygon':
                return coords(s.exterior)+''.join(coords(i) for i in s.interiors)
            if hasattr(s,'geoms'):
                return ''.join(map(d,s.geoms))
            return ''
        lines=[f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {self.width} {self.height}" fill-rule="evenodd">']
        if clip:
            lines.append(f'<clipPath id="field"><rect width="{self.width}" height="{self.height}" rx="{clip}"/></clipPath><g clip-path="url(#field)">')
        for ink,p in self.layers:
            ds=d(p.simplify(precision))
            if ds:lines.append(f'<path fill="{palette[ink]}" d="{ds}"/>')
        if clip: lines.append('</g>')
        return '\n'.join(lines+['</svg>\n'])
