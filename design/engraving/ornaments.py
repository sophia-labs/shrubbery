"""Smaller blocks. The same eight-point register keeps reappearing."""
from cuts import *
from landscapes import arch, graver, glass, spire, row, firmament


def join_side(p,q,x=0,y=0,k=1,flip=False):
    p.compose(q,x,y,-k if flip else k,sy=k)


def sigil(p,x,y,r,ink='book',gold='amber',sky='patina',inner=None):
    p.add(ink,disk(x,y,r))
    p.add(gold,ring(x,y,r-7,r-10.5))
    p.add(gold,ring(x,y,r-23,r-27))
    p.add(sky,disk(x,y,r-32))
    for i in range(80):
        t=i*pi/40
        c,s=cos(t),sin(t)
        if i%5==0:
            p.add('paper',star(x+(r-17)*c,y+(r-17)*s,6,6,inner=.38))
        else:
            p.add(gold,sliver(x+(r-21)*c,y+(r-21)*s,x+(r-12)*c,y+(r-12)*s,3.2))
    if inner:
        p.add(inner,disk(x,y,r*.64))
    return disk(x,y,r-32)


def nib(x,y,tx,ty,t):
    return path((x,y),(x*.76+tx*.24-t,y*.69+ty*.31,
                       x*.22+tx*.78+t,y*.32+ty*.68,tx,ty))


def laurel(x,y,tx,ty,a,b,amount=9,w=40,ink='book',pale='reed'):
    """A twig turned in the hand. Alternate light and dark pairs of leaves."""
    p=Print(640,600)
    pts=curve((x,y),(a,b),(tx,ty),n=2*amount+6)
    p.add(ink,graver(pts[:-2],8,.6,.3,1))
    p.add(ink,graver(pts[-6:],w*.32,1))
    for i in range(amount):
        for side in [-1,1]:
            j=2*i+2+(side>0)
            x0,y0=pts[j]
            u,v=pts[j+1]
            t=((x0-u)**2+(y0-v)**2)**.5
            u,v=(u-x0)/t,(v-y0)/t
            r=w*(1-i/amount*.39)
            c,s=side*v,-side*u
            pt=(x0+r*(c*.94+u*.95), y0+r*(s*.94+v*.95))
            spine=curve((x0,y0),(x0+(c*.78+.16*u)*r,y0+(s*.78+.16*v)*r),pt,n=16)
            leaf=graver(spine,r*.5,.86)
            p.add(ink,leaf.buffer(2.4))
            if side<0:
                p.add(pale,leaf)
                p.add(ink,graver(spine,2.8,.9))
            else:
                p.add(pale,graver(spine,3.2,1))
    for j in range(3,len(pts)-4,5):
        x0,y0=pts[j]
        p.add(ink,disk(x0,y0,7,n=8))
        p.add('amber',disk(x0,y0,4,n=8))
    return p


def quarto(x,y,w,h,calf=False,red=False):
    """A book lying flat, seen from the tail. The spine is at the left."""
    p=Print(560,560)
    b=6 if calf else 3.2
    p.add('paper',roundrect(x,y,w,h,min(14,h/2-1)))
    # Boards, then the round of the spine, then the leaves.
    p.add('book',sliver(x+w+3,y+b/2,x+6,y+b/2,b))
    p.add('book',box(x+16,y,x+w-3,y+b))
    p.add('book',box(x+16,y+h-b,x+w,y+h))
    spine=silhouette((x+34,y),(x+4,y-1,x-7,y+h*.3,x-7,y+h*.5),
                     (x-7,y+h*.7,x+4,y+h+1,x+34,y+h),(x+24,y+h*.7,x+24,y+h*.3,x+34,y))
    p.add('book',spine)
    if calf:
        for i in range(2):
            p.add('paper',graver(path((x+7+9*i,y+4),(x+1+9*i,y+h*.35,x+1+9*i,y+h*.65,x+7+9*i,y+h-4)),2.6))
    else:
        # Limp vellum: a flat back, and a pair of ties at the fore-edge.
        p.add('paper',spine.buffer(4))
        p.add('book',line(path((x+42,y+b/2),(x+3,y+b/2,x+5,y+3,x+5,y+h/2),(x+5,y+h-3,x+3,y+h-b/2,x+42,y+h-b/2)),b))
        for d,e in [(-4,0),(9,17)]:
            p.add('book',graver(path((x+w-9,y+h/2),(x+w+8+d,y+h/2-8,x+w+8+d,y+h+6,x+w+4+d,y+h+38-e)),4.4,.8,.12,1))
    n=max(3,round((h-2*b)/6.2))
    for i in range(n):
        v=y+b+(i+1)*(h-2*b)/(n+1)
        r=(17*i+7)%11
        if red and i==3:
            p.add('rust',graver([(x+30+k*(w-44)/30,v) for k in range(31)],5,.8,.15,.9))
            continue
        p.add('book',graver([(x+30+k*(w-44-7*r)/30,v+.7*sin(k*.4+i)) for k in range(31)],2.9,.55,.12,1))
    return p


def cranium():
    """Yorick, without his jaw. The light comes from the left."""
    p=Print(560,560)
    cx=280
    def two(c,shape,clip=None):p.add(c,both(shape,cx),clip)
    def dark(shape,clip=None):p.add('book',mirror(shape,cx),clip)
    curve1=silhouette((283,110),(228,102,138,139,150,246),
        (149,264,175,278,158,303),(141,315,158,341,184,343),
        (214,347,208,368,213,394),(288,394))
    skull=both(curve1,cx).union(box(266,139,294,394))
    p.add('book',skull.buffer(3).union(move(skull,3.5,1.5).buffer(3)))
    p.add('paper',skull)
    # The round of the vault: many lines away from the light, few towards it.
    vault=curve((283,110),(228,102),(138,139),(150,246),n=80)
    for j in range(9):
        d=4+6.6*j
        out=[]
        for k in range(2*j,67-j):
            (x,y),(u,v)=vault[max(k-1,0)],vault[k+1]
            r=((u-x)**2+(v-y)**2)**.5
            out.append((vault[k][0]+d*(y-v)/r*-1,vault[k][1]+d*(u-x)/r*-1))
        dark(graver(out,4.6-.32*j,.85),skull)
    for j in [0,1]:
        p.add('book',graver(path((157+7*j,252-9*j),(151+7*j,205,171+7*j,167,199+5*j,146+4*j)),3),skull)
    for j in range(12):
        d=6*j
        arc=graver(path((168+d,181+d*.44),(143+d,237,179+d*.98,252,165+1.01*d,307-d*.5)),3)
        if j<9:dark(arc,skull)
        if j in (0,2):p.add('book',arc,skull)
    socket=silhouette((261,259),(257,221,204,227,185,246),
                   (176,268,180,314,205,312),(247,315,264,283,261,259))
    two('book',socket)
    two('book',graver(path((162,264),(179,212,233,202,266,240)),8))
    two('book',graver(path((183,268),(193,222,259,220,264,270)),4))
    for j in range(4):
        two('book',graver(path((188-4*j,288+j*6),(179-5*j,341+j*5,246+j*3,315+j*7,254+j*3,290+j)),4.3-.5*j))
    for j in range(7):
        x=209+5*j
        two('book',sliver(x,314+j*7,x+18,363+j*2,4))
    for j in range(5):
        d=7*j
        arc=graver(path((165+d*.84,308+d*.56),(143+d*.95,349,220,345+d*.5,210+d*.5,370)),3.3)
        dark(arc,skull)
        if j<3:p.add('book',arc,skull)
        two('book',graver(path((200+d,203+d*.25),(230+d,162+d,253+d*.76,231+d*.3,277-d*.4,253+d)),2.3),skull)
    two('book',graver(path((229,338),(221,360,225,370,222,392)),6.5))
    two('book',graver(path((273,291),(263,287,265,255,255,244)),3.5))
    two('book',silhouette((280,284),(261,305,239,348,264,348),(280,327)))
    two('book',sliver(253,360,217,325,5))
    two('book',sliver(219,333,229,385,9))
    two('book',sliver(257,297,266,272,5))
    p.add('book',silhouette((215,373),(251,385,311,385,345,373),(339,398),(221,398)))
    for i in range(8):
        x=219+17.25*i
        y=376-1.1*abs(3.5-i)**1.76
        tooth=roundrect(x,y,15,33,5)
        p.add('book',tooth.buffer(2.6))
    for i in range(8):
        x=219+17.25*i
        y=376-1.1*abs(3.5-i)**1.76
        p.add('paper',roundrect(x,y,15,33,5))
        p.add('book',graver(path((x+7,y-13),(x+2,y-6,x+2,y+4)),3))
    # The suture.
    p.add('book',graver(path((275,131),(283,167),(259,176),(278,178),(273,206)),3))
    p.add('book',sliver(273,181,245,194,3))
    return p


def yorick(red=True):
    """The red line is in the long quarto only."""
    p=Print(560,560)
    # The short quarto in limp vellum on the long one in calf: 1603 on 1604.
    p.compose(quarto(62,472,414,56,calf=True,red=red))
    p.compose(quarto(110,444,376,26))
    p.compose(cranium(),-50.4,-38,1.18)
    return p


def envelope(w=404,h=224,line=5,seal=36):
    """A sealed letter: its edge, its folds, and very little else."""
    p=Print(w,h)
    u=w/2
    plate=box(7,7,w-7,h-7)
    p.add('book',plate.buffer(line*.4).union(move(plate,line*.45,line*.45).buffer(line*.4)))
    p.add('paper',plate.buffer(-line*.5))
    v=h*.58
    for s in [1,-1]:
        x=u-s*(u-9)
        p.add('book',sliver(x,h-9,u-s*seal*.6,h*.5,line*.8),plate)
        p.add('book',graver([(x,9),(u-s*(u-9)*.5,9+(v-9)*.5),(u,v)],line*1.3,.7,.2,1))
    # Wax. It has spread a little unevenly.
    wax=[(u+seal*(1+.035*sin(3*a+1)+.025*sin(5*a))*cos(a),v+seal*(1+.035*sin(3*a+1)+.025*sin(5*a))*sin(a)) for a in [tau*k/90 for k in range(90)]]
    wax=polygon(*wax)
    p.add('paper',wax.buffer(line*.7))
    p.add('rust',wax)
    p.add('paper',ring(u,v,seal*.72,seal*.72-2))
    return p


def moth():
    p=Print(620,400)
    def pair(colour,s,clip=None):p.add(colour,both(s,310),clip)
    # Fore and hind wings have different venation. A band breaks at each vein.
    hind=silhouette((309,231),(187,160,96,213,134,292),(129,312,150,334,169,332),
                    (178,358,200,365,219,352),(264,372,274,328,288,315))
    back=both(hind,310)
    p.add('book',back.buffer(3))
    # Rays of paper, cut outward from the body almost to the scallops. What is
    # left between them is line, so the hindwing is a half-tone.
    leaf=back.buffer(-4.5)
    for i in range(21):
        a=radians(73+5*i)
        k=1.17 if i%2 else 1
        x,y=287+166*k*cos(a),200+146*k*sin(a)
        q=curve((306,229),(264,212+i*3.4),(x,y))
        pair('paper',graver(q,12 if i%2 else 9.5,1.5,.1,.97),leaf)
        if i%2:
            pair('book',graver(q,2.6,1.3,.35,.95),back)
    for i in range(7):
        a=radians(102+8*i)
        pair('book',disk(240+106*cos(a),256+87*sin(a),8),back)
        pair('paper',disk(240+106*cos(a),256+87*sin(a),5),back)
    upper=silhouette((302,233),(271,175,139,68,31,73),
        (17,125,54,190,99,222),(151,268,198,243,257,255),(290,264,303,250,302,233))
    front=both(upper,310)
    p.add('paper',front.buffer(6))
    p.add('book',front.buffer(3))
    p.add('paper',front)
    pair('book',silhouette((320,234),(225,188,199,252,61,123),(63,261,228,281,320,234)),front)
    pair('book',silhouette((17,51),(91,66,153,112,129,208),(64,208,42,191,23,176)),front)
    pair('paper',silhouette((144,93),(225,111,315,218,314,260),
                    (259,180,166,221,144,93)),front)
    band=silhouette((93,244),(120,196,170,124,124,78),
                    (150,77),(212,143,138,225,143,271)).intersection(upper)
    pair('paper',band)
    for i in range(24):
        y=80+i*8
        pair('book',graver(path((90,y+10),(120,y-2,150,y+1,190,y+12)),3.4,1,.1,.9),both(band,310))
    for i in range(11):
        x,y=49+14*i,129+11*i
        if i>5:x-=32
        pair('book',graver(path((302,238),(221,159+i*14,x+25,y+5,x,y)),6.1,.65,.06,.9),front.difference(both(band,310)))
    for i in range(5):
        pair('book',graver(path((176+i*18,129+i*10),(162+i*18,158+i*8,202+i*18,193+i*12)),4.8))
    pair('book',graver(path((34,81),(62,74,194,107,265,192)),8))
    for i in range(8):
        x=69+i*18
        y=104+5.7*i
        pair('paper',sliver(x,y,x+28,y+14,4),front)
    for x,y,r in [(82,132,12),(110,154,10),(108,108,6),(68,113,4),(56,162,6),(67,177,4),(78,192,6),(153,232,5),(180,237,7)]:
        pair('paper',disk(x,y,r),front)
    # The body, antennae and scales.
    body=disk(310,252,16,84).union(disk(310,224,22,43)).union(disk(310,189,19))
    p.add('paper',body.buffer(3.5))
    p.add('book',body)
    for i in range(9):
        y=212+i*12
        p.add('paper',graver(path((299,y),(307,y+7,319,y+4,322,y)),3.4))
    pair('paper',disk(302,186,4))
    pair('book',graver(path((306,193),(286,140,268,117,250,107)),5,.8,.3,.81))
    pair('book',disk(251,106,5,8))
    return p


def field_post():
    p=Print(720,572)
    # The letter is mounted slightly askew under its visitor.
    for ink,shape in envelope(437,243).layers:
        p.add(ink,move(rotate(shape,-7,origin=(217,120)),146,292))
    visitor=[(c,move(rotate(s,10,origin=(310,228)),57,14,.965)) for c,s in moth().layers]
    # Its shadow is what says it has landed.
    body=union([s for _,s in visitor])
    sheet=move(rotate(box(12,12,372,231),-7,origin=(217,120)),146,292)
    p.hatch('book',move(body,10,15).intersection(sheet),-7,7,2.3,0)
    for c,s in visitor:
        p.add(c,s)
    return p

def sky_arc(p,x=240,y=218,r=165):
    window=disk(x,y,r).intersection(box(0,0,480,248))
    p.add('book',window.buffer(5))
    p.add('amber',window)
    p.add('oat',disk(x,y,r-12),window)
    p.rays('amber',window,x,y-19,39,r+90,84,4,vary=31,taper=1)
    p.rim('book',disk(x,y,r-10),3,window)


def sill(p,y=254):
    p.add('book',polygon((35,y-7),(445,y-7),(453,y-1),(437,y+9),(43,y+9),(27,y-1)))
    p.add('amber',sliver(49,y+2,440,y+1,5))
    for x in [8,471]:
        p.add('book',disk(x,y-3,6))
    p.add('book',star(240,y+6,41,21,inner=.45))
    p.add('amber',star(240,y+6,22,14,inner=.47))


def spine(w,h,leather='book',lines='amber',station=0):
    p=Print(w,h)
    inner=roundrect(0,0,w,h,7)
    p.add('book',inner.buffer(5))
    p.add(leather,inner)
    p.add(lines,sliver(6,7,6,h-12,4.4))
    p.add('book',box(w-8,3,w-3,h-2))
    for y in range(41,h-40,9):
        p.add(lines,sliver(w-8,y,w-16,y+11,3.2))
    for dy in [14,37,h-41,h-16]:
        p.add('book',roundrect(-1,dy-4,w+2,11,3))
        p.add(lines,roundrect(-1,dy-3,w+2,4,1))
    if station==0:
        p.add(lines,star(w/2,h*.48,w*.38,w*.59,inner=.29))
        p.add('paper',star(w/2,h*.48,w*.19,w*.31))
        for i in [-1,1]:p.add(lines,disk(w/2,h*.48+i*w*.65,3))
    elif station==1:
        p.add('book',box(9,48,w-9,h-49))
        for j in range(6):p.add(lines,box(16,56+j*10,w-16,60+j*10))
    else:
        for j in range((h-95)//12):
            p.add(lines,graver([(10,48+j*12),(w*.5,55+j*12),(w-10,48+j*12)],5))
    return p


def shelves():
    p=Print(480,288)
    sky_arc(p)
    p.compose(laurel(135,248,46,130,57,232,5,27))
    p.mask = box(15,3,433,249)
    for x,y,w,b,gold,i,r in [
        (90,65,52,'rust','light',0,0),
        (151,22,62,'book','amber',2,0),
        (222,84,57,'reed','paper',1,0),
        (352,44,57,'book','paper',0,-18),
    ]:
        for c,a in spine(w,248-y,b,gold,i).layers:
            p.add(c,move(rotate(a,r,origin=(w,248-y)),x,y))
    p.mask = p.field
    sill(p)
    return p


def quill():
    p=Print(400,300)
    x0,y0=0,260
    end=(267,11)
    shape=silhouette((33,225),(44,105,114,59,267,11),
        (179,65,227,180,33,225))
    p.add('book',shape.buffer(5))
    p.add('paper',shape)
    n=path((x0,y0),(132,79,172,89,267,11))
    p.add('rust',polygon(*n,(238,216),(38,250)),shape)
    for i in range(3,42):
        x,y=path((x0,y0),(132,79,172,89,267,11),n=45)[i]
        p.add('book',graver(path((x-3,y),(x-10,y-50,x+80,y-123)),4),shape)
        p.add('book',graver(path((x,y),(x+58,y-19,x+122,y-71)),4),shape)
    p.add('paper',graver(n,12,.62,.38,1))
    p.add('book',graver(n,6,.75,.35,1))
    p.add('book',polygon((1,258),(9,234),(23,240)))
    return p


def facing():
    p=Print(480,288)
    sky_arc(p)
    cover=both(silhouette((240,218),(94,171,139,189,22,192),
                     (55,249),(240,266)),240)
    p.add('book',cover.buffer(5))
    p.add('book',cover)
    p.add('amber',both(sliver(61,239,240,251,6),240))
    def folio(j):return path((51+17*j,227-88*j),(121+25*j,227-92*j,142+47*j,219-85*j,240,249-j*76))
    for j,col in [(0,'amber'),(.1,'paper'),(.17,'book'),(.22,'paper'),(.28,'book'),(.34,'paper'),(.4,'book'),(.5,'paper'),(.68,'book'),(.77,'paper')]:
        p.add(col,both(polygon(*folio(j),*folio(1)[::-1]),240))
    pages=both(silhouette((240,165),(190,110,117,103,43,128),
                    (76,186),(157,174,213,177,240,210)),240)
    p.add('book',pages.buffer(6))
    p.add('paper',pages)
    for i in range(5):
        p.add('book',both(graver(path((70+6*i,133+i*10),(135,110+i*12,203,138+i*8,222,167+i*6)),4.7,.9,.42,.99),240))
    p.add('book',graver(path((230,149),(245,187),(241,256)),8))
    p.compose(quill(),218,3,.92)
    sill(p,259)
    return p


def meridian():
    p=Print(480,288)
    p.add('book',disk(240,132,107))
    p.add('amber',ring(240,132,101,96))
    p.add('book',polygon((168,253),(212,230),(232,212),(248,212),(268,230),(312,253)))
    p.add('amber',sliver(201,249,239,226,6))
    # Two oblique planes and three linked stars, laid against the ecliptic.
    for a in [-12,32]:
        for w in [64,22]:
            e=rotate(disk(240,132,94,w),a,origin=(240,132))
            p.rim('reed',e,2.8)
    for j in range(7):
        x=155+j*24
        y=150-8*j
        p.add('paper',star(x,y+26-(j%3)*36,4,7))
    rim=rotate(disk(240,132,145,100),-34,origin=(240,132))
    p.rim('book',rim,17)
    p.rim('amber',rim,7)
    a,b,c=(168,144),(251,63),(305,155)
    p.stroke('book',[a,b,c,a],15)
    p.stroke('paper',[a,b,c,a],5)
    for x,y in [a,b,c]:
        p.add('book',disk(x,y,24))
        p.add('amber',disk(x,y,18))
        p.add('book',star(x,y,13,16))
    for x,y,r in [(84,108,25),(59,201,12),(374,174,19),(415,78,31),(148,39,10)]:
        p.add('book',star(x,y,r,r*1.3,inner=.41))
        p.add('amber',star(x,y,r*.64,r*.96))
    sill(p)
    return p


def cabinet():
    p=Print(1440,288)
    for i,draw in enumerate([shelves,facing,meridian]):
        p.compose(draw(),i*480,0)
    return p

def lyre(dark='bowl',red=False):
    """Seven strings and what holds them.

    They are ink until they cross into the bowl, and paper from there down.
    dark may also be 'field' (behind the strings) or None (line throughout)."""
    field,deep=dark=='field',dark=='bowl'
    p=Print(540,430)
    def pair(c,s,clip=None):p.add(c,both(s,270),clip)
    def shade(s,clip=None):p.add('book',mirror(s,270),clip)
    branch=path((232,345),(74,247,163,156,126,85),(94,19,175,9,180,61),(181,87,136,87,147,56))
    arm=graver(branch,41,.63,.38,.985)
    if field:
        inner=[(x,y) for x,y in branch[:34] if y>106]
        p.add('book',polygon(*inner,*[(540-x,y) for x,y in inner[::-1]]))
    p.add('book',roundrect(128,101,284,13,5))
    # The two horns terminate in volutes above the yoke.
    pair('book',arm.buffer(2.4))
    shade(move(arm,-2.5,0).buffer(2.4))
    pair('paper',arm)
    def rib(n,w,a,b):
        out=[]
        for j in range(a,b):
            (x,y),(u,v)=branch[j-1],branch[j+1]
            d=((u-x)**2+(v-y)**2)**.5
            out.append((branch[j][0]+n*(v-y)/d,branch[j][1]-n*(u-x)/d))
        return graver(out,w,.8)
    p.add('book',rib(-7,2.6,8,58),arm)
    for n,w,a,b in [(-13,3.2,6,50),(-8,3.2,6,60),(-3,2.9,8,54),(2,2.4,10,40),(7,2,12,31)]:
        shade(rib(n,w,a,b),both(arm,270))
    pair('book',disk(152,58,8.5))
    bowl=both(silhouette((270,276),(216,289,192,230,154,236),
                         (108,244,131,369,253,391),(276,390)),270)
    p.add('book',bowl.buffer(2.4).union(move(bowl,2.5,2).buffer(2.4)))
    p.add('paper',bowl)
    inset=both(silhouette((270,291),(201,303,191,240,149,254),
                         (133,277,163,358,270,372)),270)
    p.rim('book',inset,1.9)
    for n in range(13):
        d=7.6*n
        shade(graver(path((153+d,254+d*.44),(161+d,291,207+d*.57,359,267,371)),4.6-.27*n),inset)
    if deep:
        p.add('book',inset)
        for n in range(7):
            d=8.2*n
            p.add('paper',graver(path((150+d,262+d*.40),(156+d,297,200+d*.6,352,262,369)),4.8-.42*n,.8),inset)
    for i in range(-3,4):
        x=270+23*i
        s=[(x,107),(270+i*12,331)]
        ink='rust' if red and i==1 else 'book'
        w=3.7-.45*i
        p.stroke('paper',s,w+3.6,bowl)
        if field:p.stroke('paper',s,w)
        p.stroke(ink,s,w,bowl if field else None)
        if deep:
            p.stroke('book',s,w+4,inset)
            p.stroke('rust' if red and i==1 else 'paper',s,w,inset)
        p.add('book',disk(x,96,5))
        p.add('book',box(x-1.5,96,x+1.5,104))
    p.add('paper' if deep else 'book',roundrect(224,326,92,7,3.5))
    # One foot.
    p.add('book',silhouette((246,393),(246,402,232,404,220,408),(320,408),(308,404,294,402,294,393)))
    return p


def swift_post(red='seal'):
    """The return post. Nothing is in the sky but the way it came."""
    p=Print(788,370)
    for a in [path((398,262),(505,306,640,300,762,226)),path((436,292),(530,322,636,318,716,280))]:
        p.add('book',graver(a,3.6,.9))
    # Long fork of the tail.
    p.add('book',silhouette((291,163),(379,124,464,166,705,74),
        (620,146,489,157,461,186),(509,195,593,236,638,264),
        (421,201,402,231,304,209)))
    p.add('paper',graver(path((394,175),(535,145,594,142,678,91)),7))
    p.add('paper',graver(path((398,199),(458,182,539,217,589,243)),6))
    # Pointed near and far wing. Pale marks are cut along the vanes.
    upper=silhouette((277,161),(363,84,490,48,653,11),
        (588,56,565,68,538,77),(550,76,557,76,565,74),(496,108,475,113,456,115),
        (480,116),(422,135,380,155,327,179))
    p.add('book',upper.buffer(2))
    for i in range(12):
        p.add('paper',graver(path((308,153),
               (377+i*4,112+i*6,542-i*9,70,654-i*15,7+i*9)),3.55),upper)
    fore=silhouette((244,159),(149,129,126,59,31,8),
        (152,29,300,46,360,172),(292,191))
    p.add('paper',fore.buffer(5))
    p.add('book',fore.buffer(2))
    for i in range(11):
        p.add('paper',graver(path((355-i*9,153+i*3),
                       (261-i,62+i*8,168-i*4,57+i*3,26+i*10,9+i*7)),4.15),fore)
    side=silhouette((151,177),(189,171),(230,99,286,125,335,145),
                    (367,160,425,157,475,167),(418,199,358,254,280,230),
                    (235,216,212,182,151,177))
    p.add('book',side.buffer(2.6))
    p.add('paper',silhouette((209,179),(268,179,310,224,442,180),
                            (258,317,212,175,209,179)),side)
    throat=silhouette((202,174),(222,153,259,176,263,210),(223,212,208,181,202,174))
    if red=='throat':
        p.add('rust',throat)
    else:
        p.add('paper',throat)
        for j in range(7):
            p.add('book',sliver(212+j*7.5,166+j*2+j*j*.35,220+j*6.6,190+j*3.2,4.2),throat)
    p.add('paper',disk(234,151,10))
    p.add('book',disk(230,151,6))
    p.add('paper',graver(path((209,149),(233,121,267,147,291,146)),4))
    for j in range(8):
        p.add('book',sliver(270+j*11,187+6*sin(j/3),310+j*6,238,4))
    p.add('book',polygon((152,178),(192,167),(197,182)))
    p.add('paper',sliver(192,175,160,178,2))
    # Letter dangling from a silk tie.
    p.add('book',graver(path((164,180),(164,236),(203,266)),5,.8,.12,.95))
    for c,s in envelope(241,126,3.8,21).layers:
        if c=='rust' and red!='seal':c='book'
        p.add(c,move(rotate(s,10,origin=(100,33)),112,218))
    return p

def gate_leaf():
    """Left half of the portal, in the manner of a bookplate."""
    p=Print(960,592)
    # A distant observatory rises above the colonnade
    spire(p,223,478,69,231,131)
    spire(p,151,472,46,182,60)
    spire(p,105,476,38,147,52)
    for x,y,w,h in [(95,452,66,79),(53,472,56,58),(156,457,58,101),(209,449,63,100)]:
        row(p,x,y,w,h,35,'book','oat','amber',x%3==0)
    # Shadows under the colonnade
    p.add('book',box(47,409,343,514))
    p.add('amber',box(42,409,336,415))
    p.add('book',box(34,393,347,407))
    p.add('paper',box(37,398,348,401))
    for i in range(6):
        xx=55+43*i
        vault=arch(xx,424,34,70)
        p.add('reed',vault)
        p.add('book',move(vault,6,3),vault)
        for j in range(3):
            p.add('amber',sliver(xx+6,467-9*j,xx+28,452-9*j,2.8))
    # Tall stepped opening
    p.add('book',polygon((286,514),(286,216),(270,204),(270,164),(307,164),(322,127),
                         (350,127),(370,188),(353,200),(353,514)))
    p.add('amber',box(291,184,303,490))
    p.add('paper',box(310,202,315,493))
    for x in [320,327,334]:
        p.add('reed',box(x,205,x+3,500))
    for j in range(21):
        y=223+12*j
        p.add('book',sliver(291,y,304,y-11,3.8))
    for y in [171,192,450,476,493]:
        p.add('book',box(272,y-2,352,y+13))
        p.add('amber' if y in (171,476) else 'paper',box(278,y+2,352,y+7))
    # A door opening towards us, in perspective
    panel=polygon((278,493),(278,251),(196,297),(196,530))
    p.add('book',panel.buffer(6))
    p.add('patina',panel)
    p.hatch('book',panel,-50,7,2)
    p.rim('amber',panel.buffer(-9),4)
    p.add('book',panel.buffer(-16))
    p.add('amber',star(236,387,19,59))
    p.add('paper',star(236,389,8,35))
    p.add('amber',disk(215,460,5))
    # The eye of each column
    p.add('book',disk(319,254,35))
    p.add('amber',ring(319,254,31,26))
    p.add('paper',star(319,254,21,31,inner=.26))
    p.add('amber',star(319,254,12,21,inner=.3))
    # Arch across the blue heavens
    for i in range(6):
        p.add('book',sliver(28-i*4,498+i*8,298,499+i*3,5))
    return p


def gate():
    p=Print(960,592)
    firmament(p,480,323,299,sky='oat',ray='amber')
    p.layers=[(c,s.intersection(box(0,0,960,566))) for c,s in p.layers]
    # Narrow the inner field over the far bank
    backdrop=arch(344,116,272,387)
    p.add('book',backdrop.buffer(31))
    p.add('amber',backdrop.buffer(23))
    p.add('book',backdrop.buffer(16))
    p.add('paper',backdrop.buffer(7))
    p.add('patina',backdrop)
    for j in range(21):
        p.add('reed',box(300,213+8*j,655,216+8.1*j),backdrop)
    p.add('oat',disk(480,277,92))
    p.add('amber',disk(480,277,81))
    p.rays('oat',disk(480,277,82),480,277,34,98,82,3,vary=6)
    p.add('book',disk(480,277,33))
    p.add('paper',star(480,277,26,39))
    for x,y,r in [(480,164,21),(405,205,11),(555,205,11),(378,258,6),(580,266,5),(440,173,4),(515,171,4)]:
        p.add('paper',star(x,y,r,r*1.5))
    # The stars converge on the first stair.
    for i in range(3):
        q=polygon((333,276+i*33),(412,327+i*21),(449,319+i*24),(498,352+i*19),
             (541,319+i*32),(619,286+i*44),(627,399),(334,399))
        p.add(['reed','patina','book'][i],q,backdrop)
        p.hatch(['paper','reed','reed'][i],q.intersection(backdrop),-36,7,1.9)
    p.add('book',box(338,390,621,507))
    for j in range(7):
        p.add('patina',box(324,381+j*15,616,385+j*15))
    for j in range(12):
        y=374+j*10+j*j*.54
        x=35+j*6+j*j*1.26
        h=(j*.53+6)
        p.add('book',box(480-x,y-4,480+x,y+20))
        p.add('paper',box(480-x,y,480+x,y+h))
        p.add('amber',sliver(479-x,y+h+2,527+x*.6,y+h,4))
    left=gate_leaf()
    p.compose(left)
    p.compose(left,960,0,-1,sy=1)
    # Diamond keystone
    p.add('book',polygon((480,17),(549,68),(480,128),(411,68)))
    p.add('amber',polygon((480,27),(536,68),(480,116),(424,68)))
    p.add('book',disk(480,65,27))
    p.add('paper',disk(480,58,9))
    p.add('paper',polygon((480,56),(471,79),(489,79)))
    # A reader has paused on the steps, facing away.
    p.add('book',disk(474,337,10))
    p.add('paper',graver(path((468,340),(459,343,453,372,446,393)),3.8))
    p.add('book',silhouette((471,344),(455,351,463,356,450,394),(461,390),
                     (454,419),(467,417),(474,389),(474,415),(482,415),
                     (482,395),(494,396),(487,359,481,346,471,344)))
    p.add('paper',sliver(457,392,469,352,4))
    p.add('rust',polygon((483,351),(505,359),(520,350),(507,364),(482,357)))
    p.add('paper',sliver(472,410,472,382,7))
    p.add('amber',sliver(465,361,475,357,5))
    p.add('rust',graver(path((462,345),(473,348,477,344,484,350)),6,.84,.35,.81))
    for j in [0,1]:
        join_side(p,laurel(233,538,42,411,84,548,9,39,'book','reed'),j*960,flip=bool(j))
    # A flat base to finish the steps, clear of the roundel.
    p.add('book',box(211,559,749,575))
    p.add('amber',box(222,563,738,567))
    p.add('book',star(480,567,70,23,inner=.52))
    p.add('paper',star(480,567,31,14,inner=.37))
    return p


def thread():
    """A fox takes a thread through the catalogue. The little knots are
    the same four-pointed stars as the bearings on the armillary sphere."""
    p=Print(840,328)
    def cut(c,*parts,edge=5):
        a=silhouette(*parts)
        if edge:p.add('book',a.buffer(edge))
        p.add(c,a)
        return a
    def nick(c,*pts,w=3,mask=None):
        p.stroke(c,path(*pts),w,mask)
    sun=disk(414,150,135)
    p.add('book',sun.buffer(8))
    p.add('amber',sun)
    p.add('book',ring(414,150,129,125))
    p.rays('paper',sun.buffer(-11),414,159,88,360,128,2.4,vary=40)
    p.add('amber',disk(414,150,84))
    for x,y,w in [(232,47,12),(164,105,8),(519,23,8),(800,95,14),(277,29,6),(93,199,9)]:
        p.add('book',star(x,y,w,w*1.66,inner=.28))
        p.add('amber',disk(x,y,w*.36))
    # The far legs in shadow.
    cut('book',(387,128),(369,184,340,183,319,206),(255,276),
        (212,270),(211,257,231,250,253,254),(263,202),(260,151),(297,121))
    cut('patina',(366,164),(348,184,320,194,301,218),(245,264),
        (288,197),(292,154),edge=0)
    cut('book',(468,142),(533,157),(584,251),(596,257),(611,248),
        (617,250,627,260,623,266),(583,279),(572,275),(528,224),(494,205))
    for j in range(4):p.add('reed',sliver(512+10*j,198+3*j,570,258-j,4))
    # The brush with a flame of pale hair at its tip.
    tail=cut('rust',(344,111),(221,158,200,219,86,162),
        (42,139,17,94,9,45),(46,68,81,67,114,74),
        (196,86,262,153,333,87))
    cut('paper',(16,57),(47,80,92,66,133,84),(94,84),(160,118),
        (108,101),(143,131),(93,110),(135,150),(75,119),(112,155),
        (52,124,28,92,16,57),edge=0)
    cut('book',(13,52),(66,140,183,194,302,130),
        (268,164,198,214,94,171),(42,147,18,102,13,52),edge=0)
    for j in range(8):
        nick('book' if j<5 else 'amber',(33,68+4*j),
            (148,64+15*j,140,165+7*j,287,108+6*j),w=2.6,mask=tail)
    p.add('paper',sliver(20,63,80,95,7),tail)
    # The arched back and the upper thigh. Light muzzle and bib.
    fox=cut('rust',(304,127),(339,66,368,64,447,76),
        (528,89,573,56,605,58),
        (627,73,643,123,593,170),
        (527,245,436,174,398,175),
        (354,174,336,210,263,202),
        (183,239),(114,267),(103,261,108,246,121,242),
        (161,231),(222,181),(221,163),(279,166),
        (291,140,296,134,304,127))
    cut('book',(107,263),(116,244,127,242,148,234),(218,198),(183,231),
        (242,187),(230,216),(105,276),edge=0)
    p.add('amber',sliver(268,195,163,237,9))
    flank=silhouette((225,209),(346,173,362,100,414,112),
        (463,120,466,175,533,155),(552,126),(557,203),
        (430,191),(374,205),(271,222))
    p.add('book',flank,fox)
    for j in range(7):
        nick('rust' if j%2 else 'amber',(263,212+j*5),(362,187,361,91+j*9,440,130+j*8),w=2.4,mask=fox)
    cut('paper',(370,153),(432,111,467,191,525,150),
        (564,121,554,87,615,71),(607,152,565,181,539,190),
        (530,183),(516,194),(509,184),(482,187),
        (421,163,401,151,370,153),edge=0)
    cut('amber',(291,160),(325,91,370,69,438,80),(526,92,541,66,589,68),
        (505,111,416,83,389,90),(344,98,328,116,291,160),edge=0)
    for j in range(9):
        x=415+j*13
        p.add('book',sliver(x,105+j*.4,x+35,135,3.3),fox)
    # A paw pulled forward with a little line of light above the toes.
    leg=cut('rust',(504,145),(532,92,559,144,600,157),
        (632,169,663,160,700,173),(776,198),
        (784,190,806,202,800,217),(765,217),(684,202),(610,207),
        (579,203,532,182,514,178))
    cut('book',(660,190),(698,176),(780,203),(801,204),(801,217),
        (641,205),(682,197),(642,190),edge=0)
    cut('paper',(503,160),(539,168,569,190,643,189),(613,201),
        (587,201,521,181,503,160),edge=0)
    for j in range(8):
        p.add('amber',sliver(566+j*9,149+j*2,592+j*11,172+j*2,4),leg)
    cut('rust',(516,128),(560,158),(587,182),(537,169),(504,151),edge=0)
    cut('paper',(486,168),(543,156,543,171,601,193),(555,183),(521,182),
        (517,175),(484,182),edge=0)
    for i in range(11):
        p.add('book',sliver(588+i*4,168+i*.5,618+i*4,193,2.2),leg)
    for i in range(6):
        p.add('book',sliver(579,149,551+i*12,178+i*.3,3.1))
    p.add('paper',sliver(536,156,593,178,9))
    # The thread loops through the near paws.
    thread=path((733,124),(820,131,827,174,765,212),
        (649,288,387,329,214,298),(132,282,54,203,24,241),
        (-14,289,121,317,183,240),(216,193,231,248,272,219),(298,196,299,179,332,183))
    p.stroke('book',thread,7)
    p.stroke('amber',thread,3.5)
    for x,y,r in [(*thread[34],8),(*thread[51],13),(*thread[71],9),(*thread[99],8)]:
        p.add('book',disk(x,y,r+5))
        p.add('paper',disk(x,y,r))
        p.add('rust',disk(x,y,r*.71))
    cut('book',(262,222),(284,187,314,187,349,181),(319,214,292,216,262,222),edge=0)
    p.add('reed',sliver(273,213,312,193,5))
    p.add('rust',sliver(275,206,339,179,6))
    # Pointed ears, mask, long nose and whiskers.
    cut('rust',(623,66),(667,14),(670,78))
    cut('book',(641,69),(663,34),(664,68),edge=0)
    head=cut('rust',(546,104),(602,64),(569,11),(609,22,636,40,647,56),
        (672,57,687,79,705,108),(743,123),(735,137),
        (674,141),(573,174),(599,151),(545,154),(571,134),(529,140))
    cut('book',(553,102),(603,70),(578,20),
        (608,34,633,57,631,76),(598,92),edge=0)
    cut('amber',(609,81),(615,64),(591,36),
        (610,48,627,61,623,74),edge=0)
    cut('amber',(628,86),(654,50,681,73,705,111),
        (676,94,657,89,628,86),edge=0)
    cut('book',(632,90),(650,81,673,86,687,104),
        (665,105,652,103,632,90),edge=0)
    p.add('light',disk(664,94,8,7))
    p.add('book',disk(667,94,3.1,6))
    cut('paper',(546,136),(621,110,629,99,661,109),
        (700,121),(730,130),(660,141),(587,166),(616,142),
        (557,151),(592,128),edge=0)
    nick('book',(687,127),(717,136,735,128),w=4)
    p.add('book',disk(736,125,12,9))
    p.add('paper',disk(740,121,3.3))
    for j in range(3):p.add('book',sliver(683+j*6,124-j*4,655+j*8,141+j,2.8))
    for j in range(9):p.add('book',sliver(644,103,563+j*4,111+j*4,3.1),head)
    return p




def orangery():
    """In the Garden the glass house is a library. Its steps are page edges."""
    p=Print(820,336)
    def pair(c,form,m=None):
        p.add(c,both(form,410),m)
    def ink(c,x0,y0,x,y):pair(c,box(x0,y0,x,y))
    horizon=box(2,0,818,291)
    # Sun behind the roof and distant clouds.
    ring0=disk(410,213,185)
    p.add('book',ring0.buffer(7),horizon)
    p.add('amber',ring0,horizon)
    p.add('book',ring(410,213,178,175),horizon)
    p.rays('paper',ring0.buffer(-10).intersection(horizon),410,224,89,360,141,2.7,vary=50)
    for x,y,length in [(142,96,136),(95,116,185),(136,134,136),(205,67,82)]:
        pair('patina',sliver(x+length,y,x,y,4))
    for x,y,t in [(98,80,13),(219,55,9),(275,47,7),(143,156,9)]:
        pair('book',star(x,y,t,t*1.75,inner=.23))
        pair('amber',disk(x,y,t*.36))
    # The wings and the galleries beyond their windows.
    pair('book',polygon((84,211),(198,145),(364,145),(373,292),(90,292)))
    pair('reed',polygon((109,205),(202,152),(358,152),(354,205)))
    for i in range(7):
        x=174+i*24
        pair('book',line([(x,149),(x-32,208)],5))
        pair('paper',sliver(x+3,155,x-25,205,3))
        pair('book',disk(x-3,145,6))
    ink('amber',101,210,323,215)
    for i in range(4):
        x=127+i*48
        pair('paper',arch(x,221,39,53))
        pair('patina',arch(x+6,226,27,48))
        ink('book',x+17,226,x+22,274)
        ink('book',x,240,x+39,244)
        for j in range(4):
            ink(['amber','rust','paper','light'][j],x+7+j*7,250-(j%3)*4,x+11+j*7,273)
    # Lantern at the apex.
    p.add('book',box(405,14,415,84))
    p.add('book',star(410,24,22,21,inner=.45))
    p.add('amber',disk(410,24,8))
    p.add('book',arch(378,52,64,49))
    p.add('book',box(369,83,451,92))
    p.add('amber',arch(388,61,44,22))
    for x in (400,420):p.add('book',box(x-3,62,x+3,84))
    # A ribbed, glazed vault.
    vault=arch(278,90,264,192,124).intersection(box(268,82,552,282))
    p.add('book',vault.buffer(8))
    p.add('paper',vault)
    dome=arch(278,90,264,106,122).intersection(box(262,94,558,195))
    p.add('reed',dome)
    p.hatch('patina',dome,135,11,3)
    for i in range(6):
        x=410-25.3*i
        pair('book',line(path((410,92),(410-i*18,93,x,137,x,196)),6),vault)
        pair('paper',line(path((410,94),(407-i*18,97,x-5,139,x-5,196)),3),vault)
    for j in range(2):
        arc=path((262,170-j*38),(354,188-j*33,469,188-j*33,558,170-j*38))
        p.stroke('book',arc,6,vault)
    p.add('book',box(262,190,558,207))
    p.add('amber',box(265,194,555,198))
    p.add('book',box(277,202,543,284))
    # Bookcases inside the conservatory.
    for i in range(2):
        x=286+i*37
        ink('paper',x,208,x+30,280)
        ink('patina',x+4,210,x+26,280)
        for j in range(4):
            for k in range(3):
                y=230+k*23
                ink('book',x,y,x+30,y+4)
                ink(['paper','rust','amber','book'][(k+j+i)%4],x+5+j*5,y-12-(k+j)%3*3,x+9+j*5,y)
    # Oculus and doors opening inward.
    p.add('book',arch(343,132,134,141))
    p.add('amber',arch(353,142,114,127))
    p.add('book',arch(358,147,104,127))
    p.add('paper',arch(366,154,88,126))
    p.add('book',box(366,198,454,205))
    for j in range(9):
        a=pi+j*pi/8
        p.add('book',sliver(410+44*cos(a),201+44*sin(a),410,201,6))
    p.add('book',disk(410,195,20))
    p.add('amber',star(410,195,18,19,inner=.36))
    pair('book',polygon((363,203),(397,218),(397,273),(363,285)))
    pair('rust',polygon((371,214),(391,223),(391,269),(371,275)))
    pair('amber',disk(386,247,3))
    # Pairs of cypresses and stepped hedges.
    for i,(x,y,w) in enumerate([(67,131,28),(154,128,29),(261,90,32),(108,182,25)]):
        contour=silhouette((x,y),(x+w*.48,y+35,x+w*1.43,227,x+w*.6,262),
            (x,280),(x-w*.6,262),(x-w*1.43,227,x-w*.48,y+35,x,y))
        pair('paper',contour.buffer(7))
        pair('book',contour.buffer(4))
        pair('patina',contour.intersection(box(x,y,400,280)))
        for j in range(9):
            v=y+(267-y)*(.14+j*.10)
            pair('reed',sliver(x,v+13,x+w*.76,v-11,4),both(contour,410))
            pair('book',sliver(x+2,v+10,x+w*1.35,v-10,5),both(contour,410))
        pair('amber',sliver(x,265,x,164,4))
        ink('book',x-5,264,x+5,289)
    for x,y,w in [(27,281,22),(55,273,25),(93,269,35),(134,280,22),
                  (172,271,26),(212,281,28),(256,259,34),(282,276,33),(311,282,23)]:
        a=disk(x+6,y,w)
        pair('book',a.buffer(4),horizon)
        pair('reed',a,horizon)
        pair('book',disk(x+3,y+6,w),horizon)
        for i in range(4):
            pair('patina',line(oval(x+3,y+6,w-5*i,a=193,b=300,n=32),2.4),horizon)
    ink('book',7,284,410,296)
    ink('amber',89,288,376,291)
    p.add('book',polygon((352,271),(468,271),(551,324),(269,324)))
    for i in range(5):
        ink('paper' if i<4 else 'amber',354-16*i,277+9*i,410,282+9*i)
    pair('book',sliver(297,307,41,307,5))
    pair('book',disk(25,307,5))
    p.add('book',star(410,317,45,17,inner=.55))
    p.add('amber',star(410,317,19,10,inner=.58))
    return p
