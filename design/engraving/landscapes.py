"""The keeper of the keys, descending on two banks of the same river."""
from cuts import *


def graver(pts, weight, bias=1, t0=0, t1=1):
    """A burin widening, then running out to a point."""
    inside,outside=[],[]
    for j,(x,y) in enumerate(pts):
        x0,y0=pts[max(0,j-1)]
        x1,y1=pts[min(len(pts)-1,j+1)]
        u=j/(len(pts)-1)
        t=t0+(t1-t0)*u
        a=x1-x0
        b=y1-y0
        d=max(.001,(a*a+b*b)**.5)
        r=.5*weight*max(0,sin(pi*t**bias))**.64
        inside.append((x+b*r/d,y-a*r/d))
        outside.append((x-b*r/d,y+a*r/d))
    return polygon(*inside,*outside[::-1])


def arch(a,b,w,h,r=None):
    if r is None:r=w/2
    return box(a,b+r,a+w,b+h).union(disk(a+w/2,b+r,w/2,r))


def fan(x,y,cx,cy,tx,ty,w,bend=0):
    """A feather, its shaft and the sharply cut barbs of the outer web."""
    path0=curve((x,y),(cx,cy),(tx,ty))
    outline=graver(path0,w,.75,.23,1)
    p=Print(1400,1120)
    add=p.add
    add('book',outline.buffer(5))
    add('paper',outline)
    # The shadow of the next feather makes a dark notch in this one.
    left=polygon(*path0,(tx-70,ty+95),(x-135,y+155))
    add('patina',left,outline)
    add('book',graver(path0,5,1,.15,.98))
    for n in range(2,37):
        ux,uy=path0[n]
        vx,vy=path0[n+2]
        u,v=vx-ux,vy-uy
        l=(u*u+v*v)**.5
        if l==0:continue
        u/=l
        v/=l
        for sign in [-1,1]:
            t=.69*w
            a,b=ux+u*32+sign*t*v,uy+v*32-sign*t*u
            q=curve((ux,uy),(ux+u*21+sign*t*v*.4,uy+v*21-sign*t*u*.4),(a,b),n=8)
            add('book',graver(q,3.8 if n%3==0 else 2.3,1,.05,.76),outline)
    return p


def wing():
    p=Print(1400,1120)
    # Extend the tips beyond the astrolabe. The lower row hangs almost straight down.
    # One wide fan, three rows of secondary feathers and a broad white shoulder.
    base=silhouette((625,457),(432,279,300,355,47,123),
                    (86,487,331,522,432,615),(580,709),(662,613))
    p.add('book',base)
    p.mask=polygon((12,93),(220,186),(390,334),(520,369),(640,424),(707,840),(0,841))
    for j,(x,y,cx,cy,px,py,w) in enumerate([
        (556,492,552,663,584,715,58),(539,506,494,628,528,702,63),
        (489,473,440,640,462,688,70),(445,481,374,628,385,663,77),
        (426,462,310,580,309,622,91),(398,436,209,538,225,567,103),
        (394,436,143,504,160,501,93),(396,405,195,474,91,415,105),
        (441,388,206,411,52,332,108),(391,433,106,296,27,229,106),
        (448,423,163,273,19,113,103),
    ]):
        p.compose(fan(x,y,cx,cy,px,py,w))
    for j in range(12):
        z=j/11
        x=605-354*z
        y=496-170*z
        cx=551-351*z
        cy=558-148*z
        tx=551-416*z
        ty=654-110*z-195*z*z
        inner=curve((x,y),(cx,cy),(tx,ty))
        a=graver(inner,83-15*z,.65,.24,1)
        p.add('book',a.buffer(4))
        p.add('reed' if j%3==1 else 'paper',a)
        p.add('book',graver(inner,12-6*z,1.5,.33,1))
        p.add('book',graver(inner[:24],58-19*z,1,.5,.9))
        for k in [1,2,3]:
            p.add('book',sliver(tx+3-10*k,ty-30-13*k,tx,ty,6),a)
    p.mask=p.field
    # The scalloped, dark shoulder overlays the feather roots.
    crest=path((648,453),(470,252,298,365,65,167))
    shape=polygon(*crest,*path(crest[-1],(244,456,374,341,557,611),(634,591)))
    p.add('book',shape.buffer(7))
    p.add('paper',shape)
    p.add('book',graver(path((608,515),(474,297,241,469,65,167)),87,.7,.28,1))
    for j in range(8):
        p.add('book',graver(path((575-4*j,568-7*j),(479-j,438-j*13,362,447-4*j,226,325-7*j)),2.8,.9),shape)
    for k in range(42):
        i=14+k
        a,b=path((592,506),(439,303,241,463,76,180),n=70)[i]
        p.add('book',graver(path((a,b),(a-18,b+17,a-27,b+27)),3),shape)
    for j in range(21):
        i=2+j
        a,b=crest[i]
        w=1-i/34
        c=path((a+4,b+9),(a-19,b+24+w*31,a-47+w*7,b+28+w*69),n=12)
        p.add('book',graver(c,30,1,.11,1))
        p.add('amber',graver(c,9,1,.39,.97))
    for i in range(3):
        p.add('book',graver(path((588,411+15*i),(409,301+27*i,271,378+33*i,113,220+37*i)),4,.88),shape)
    return p


def frons():
    p=Print(1400,1120)
    def two(ink,part,clip=None):p.add(ink,both(part,700),clip)
    # White ears run out beyond the disc. The eyes are set within two rings of feathers.
    cheek=silhouette((700,326),(621,292,564,349,531,279),
        (569,359,533,414,563,488),(579,543,658,537,700,593))
    face=both(cheek,700)
    p.add('book',face.buffer(10))
    p.add('paper',face)
    two('book',silhouette((700,407),(645,304,577,376,535,284),
             (554,331,530,347,562,427),(552,492,608,533,700,568)))
    # Tufts and white facial ruff
    for i in range(7):
        a=i*8
        two('book',graver(path((708-a,581-2*i),(657-a,525,561-i,538-6*i,557-a/4,425+i*6)),4.2),face)
    for i in range(9):
        a=i*5
        two('book',graver(path((701+a*.3,394-a*.6),(660,309-a*.33,614,350-a*.53,537+a*.5,279+a*.45)),3.8,.72),face)
    two('book',silhouette((708,354),(729,277,577,342,515,242),
                       (556,326,546,320,544,390),(616,340,678,406,700,440)))
    for j in range(6):
        v=j*10
        two('reed' if j in (2,5) else 'paper',
            graver(path((689-v*.32,382-6*j),(644,312-4*j,591,354-4*j,525+v*.62,265+v*.89)),4.3))
    # Crown scalework
    for j in range(5):
        for i in range(5-j):
            x,y=700-16*i-(j%2)*7,331+12*j-2*i
            two('paper',polygon((x-4,y-7),(x+4,y-7),(x+3,y),(x,y+5),(x-3,y)))
    # Outer halo, iris and very deep pupil.
    x,y=633,427
    for col,r in [('book',79),('paper',69),('book',57),('amber',46),('book',25)]:
        two(col,disk(x,y,r))
    for i in range(29):
        t=(i+.3)*tau/29
        c,s=cos(t),sin(t)
        two('book',sliver(x+71*c,y+71*s,x+(55+i%3*3)*c,y+(55+i%3*3)*s,5.3))
        two('book',sliver(x+46*c,y+46*s,x+(32+i%4*2)*c,y+(32+i%4*2)*s,3))
    p.add('paper',disk(x+9,y-10,7))
    p.add('paper',disk(1400-x+9,y-10,7))
    # A short shelf for the white brows
    two('book',silhouette((700,421),(647,321,555,397,517,253),
                       (528,298,582,332,630,338),(697,348,700,386)))
    two('paper',silhouette((700,406),(642,302,588,374,516,250),
                       (546,352,664,343,700,443)))
    for j in range(2):
        two('book',graver(path((696,405+j*10),(650,332+7*j,594,363+7*j,544,296+j*7)),3.2))
    two('paper',silhouette((557,438),(579,529,627,478,700,552),
                       (657,495,620,518,619,473),(578,479,557,438)))
    for j in range(4):
        two('book',graver(path((566+20*j,478-2*j),(584+15*j,510-2*j,657,507+j*6,693-j*3,543+4*j)),3.3))
    for j in range(12):
        d=6*j
        two('paper',graver(path((573+d*.87,487+d*.23),(586+d*1.11,527+d*.19,656+d*.45,535+d*.31,699,565)),3.5))
    # The nib
    p.add('book',silhouette((700,416),(648,466,686,518,700,525),(714,518,752,466,700,416)))
    p.add('amber',silhouette((700,443),(675,467,694,502,700,510),(706,502,725,467,700,443)))
    p.add('paper',sliver(690,475,700,450,5))
    return p


def key(x=700,y=739):
    """Two teeth on a key the owl can actually hold."""
    p=Print(1400,1120)
    x1=x-163
    stem=box(x1+26,y-10,x+183,y+11)
    wards=polygon((x+114,y+6),(x+114,y+54),(x+130,y+54),(x+130,y+36),
                  (x+144,y+36),(x+144,y+29),(x+155,y+29),(x+155,y+52),
                  (x+170,y+52),(x+170,y+6))
    catch=union([stem,wards,ring(x1,y,43,27),box(x1+53,y-18,x1+66,y+18),
                 box(x+95,y-17,x+106,y+17),disk(x+183,y,11)])
    p.add('book',catch.buffer(7))
    p.add('amber',catch)
    p.add('paper',box(x-82,y-7,x+84,y-3))
    p.add('paper',graver(oval(x1,y,37,37,126,303),5))
    p.add('book',disk(x1,y,21))
    p.add('amber',star(x1,y,18,20))
    p.add('book',sliver(x+119,y+12,x+179,y+13,5))
    for j in range(14):
        t=j*tau/14
        p.add('book',sliver(x1+45*cos(t),y+45*sin(t),x1+32*cos(t),y+32*sin(t),4))
    for a in [-109,99]:
        p.add('book',disk(x+a,y,13))
        p.add('paper',disk(x+a,y,7))
    for j in range(12):
        p.add('book',sliver(x-31+5*j,y+11,x-22+5*j,y+2,3.2))
    return p


def keeper():
    p=Print(1400,1120)
    wings=wing()
    p.compose(wings)
    p.compose(wings,1400,0,-1,sy=1)
    def two(c,part,clip=None):p.add(c,both(part,700),clip)
    # Falconer's view. Two short legs beneath the sweep of the breast.
    two('book',silhouette((643,649),(566,649,576,548,536,536),
                          (530,627,635,675,639,743),(676,734),(675,661)))
    body=both(silhouette((700,398),(572,335,499,492,544,592),
                         (591,697,688,702,700,724)),700)
    p.add('book',body.buffer(8))
    p.add('paper',body)
    for j in range(9):
        v=j*20
        for i in range(7-(max(0,j-4))):
            a=698-i*25-10*(j%2)
            y=558+v-14*i
            f=path((a-17,y-25),(a-15,y-11,a-7,y-9,a,y),
                   (a+3,y-11,a+11,y-13,a+14,y-29),n=5)
            two('book',graver(f,10-i*.53,1),body)
    for j in range(6):
        a=j*8
        two('book',graver(path((557+a,465),(489+a,590,638,679-a*.5,690-a*.7,704-a)),6),body)
    for j in range(3):
        two('paper',graver(path((556+j*12,618),(598+j*14,650,613+9*j,683,615+j*9,735)),7))
    p.compose(frons())
    p.compose(key())
    for j in range(3):
        x,y=610+j*22,727-j%2*7
        t=silhouette((x+18,y),(x-1,y-20,x-18,y+16,x+2,y+40),
                     (x+3,y+22,x+9,y+8,x+18,y+7))
        two('book',t.buffer(5))
        two('amber',t)
        two('paper',graver(path((x-3,y+24),(x-7,y+2,x+10,y)),4))
    return p

def firmament(p,cx,cy,r,sky='oat',ray='amber',rim='book',twilight=False):
    """An engraved sky chart. The graduated ring itself makes the arch."""
    edge=disk(cx,cy,r)
    p.add(rim,edge)
    for b,w,c in [(8,4,ray),(18,2,sky),(44,4,ray),(57,5,sky)]:
        p.add(c,ring(cx,cy,r-b,r-b-w))
    for i in range(181):
        a=pi+i*pi/180
        c,s=cos(a),sin(a)
        reach=40 if i%3==0 else 33
        p.add(ray,sliver(cx+(r-23)*c,cy+(r-23)*s,cx+(r-reach)*c,cy+(r-reach)*s,3.2 if i%3 else 5))
    interior=disk(cx,cy,r-60)
    p.add(sky,interior)
    for i in range(145):
        a=.8*pi+i*pi*1.4/144
        c,s=cos(a),sin(a)
        x1,y1=cx+(r-57)*c,cy+(r-57)*s
        x2,y2=cx+32*c,cy+32*s
        width=20 if i%3==0 else 10
        p.add(ray,sliver(x1,y1,x2,y2,width),interior)
        if i%3==0 and not twilight:
            p.add('paper',sliver(x1,y1,x2,y2,4),interior)
    return edge


def glass(p,x,y,w,h,n=4,shade='book',light='amber'):
    s=arch(x,y,w,h)
    p.add(shade,s)
    for i in range(n):
        a=x+(i+.5)*w/n
        p.add(light,box(a-w/n*.19,y+4,a+w/n*.19,y+h-3),s.buffer(-2))
    p.add(shade,box(x,y+11,x+w,y+15),s)


def spire(p,x,y,w,h,tip,side=1,shade='book',lit='paper',dawn='amber'):
    """Stone belfry. The roof is hatched in its own perspective."""
    top=y-h
    peak=top-tip
    seam=x+w*.24*side
    left=x-w/2
    right=x+w/2
    face=box(left,top,right,y)
    shadow=box(seam,top,right if side==1 else left,y)
    p.add(shade,face.buffer(3))
    p.add(lit,face)
    p.add(shade,shadow)
    p.hatch(shade,face,0,9,1.8,.8)
    p.hatch(shade,box(left,top,left+w*.17,y),-40,7,2.4)
    p.hatch(lit,shadow.buffer(-3),-60,8,2.2)
    roof=polygon((left-9,top),(x,peak),(right+9,top))
    p.add(shade,roof.buffer(4))
    p.add(dawn,polygon((left-6,top),(x,peak+7),(seam-4,top)))
    p.hatch(shade,roof,0,8,2.5)
    p.stroke(shade,[(x,peak+7),(x,peak-20)],4)
    p.add(shade,disk(x,peak-16,7))
    p.add(dawn,disk(x-1,peak-18,3.4))
    for k in [0,2]:
        p.add(shade,box(left-6,top+k*19,right+7,top+k*19+7))
        p.add(lit,box(left-6,top+k*19-3,x+w*.27,top+k*19))
    window=arch(x-w*.28,top+14,w*.36,20)
    p.add(shade,window)
    if w>49:
        p.stroke(lit,[(x-w*.11,top+14),(x-w*.11,top+34)],2.7)
        if h>119:
            xx=x-w*.09
            yy=top+86
            p.add(lit,disk(xx,yy,w*.36))
            p.add(shade,disk(xx,yy,w*.31))
            p.add(lit,disk(xx,yy,w*.24))
            p.add(shade,star(xx,yy,w*.16,pts=6,inner=.32))
            p.add(shade,box(left-2,yy+w*.4,right+2,yy+w*.4+7))
    for yy in range(round(top+131),round(y-19),32):
        for xx in [x-w*.254,x+w*.054]:
            p.add(shade,arch(xx-4,yy,8,18))


def row(p,x,y,w,h,roof,shade='book',paper='paper',lit='amber',steps=False):
    """Town houses on the quay."""
    a=x+w
    e=y-h
    t=e-roof
    mid=(x+a)*.5
    gable=polygon((x,y),(x,e),(mid,t),(a,e),(a,y))
    if steps:
        base=box(x,e,a,y)
        gable=union([base]+[box(x+i*w/9,e-(i+1)*roof/5,a-i*w/9,y) for i in range(5)])
    p.add(shade,gable.buffer(3))
    p.add(paper,gable)
    p.add(shade,box(x,e,a,e+4))
    if w>32:p.hatch(shade,gable.intersection(box(x-4,t,w*.35+x,y)),44,6,2.3)
    p.add(shade,disk(mid,e-roof*.29,max(3,w*.1),n=9))
    for j in range(int(h/23)):
        for k in ([.2,.5,.8] if w>39 else [.42,.75]):
            xx=x+w*k
            yy=e+10+23*j
            p.add(shade,box(xx-4,yy,xx+4,yy+12))
            if (x+j)%5==0:p.add(lit,box(xx-2,yy+1,xx+2,yy+6))


def quay(reverse=False):
    p=Print(1400,1120,1851 if reverse else 1578)
    r=p.rng
    p.mask=box(71,0,685,1049)
    # Spires are deliberately unequal. The farther bank faces the evening sun.
    if reverse:
        spire(p,289,906,60,195,77)
        spire(p,180,904,79,235,92)
        spire(p,376,927,41,113,121)
    else:
        spire(p,171,928,42,220,82)
        spire(p,236,932,85,255,99)
        spire(p,411,945,43,153,74)
    x=120
    while x<555:
        w=r.randint(31,66)
        height=r.uniform(45,124)*(1.2-x/920)
        row(p,x,912,w,height+37,r.randint(21,62),'book','paper' if r.random()<.8 else 'oat','amber',r.random()>.54)
        x+=w-2
    p.add('book',box(70,890,562,958))
    p.add('book',polygon((72,930),(563,910),(656,935),(120,1044)))
    for j in range(16):
        q=135+j*27
        glass(p,q,897,19,53,n=1,shade='patina',light='book')
    return p


def the_banks():
    p=Print(1400,1120)
    # Distant prints fade into the river.
    p.add('oat',box(73,738,1329,963))
    for i in range(3):
        points=[]
        for j in range(49):
            x=60+j*27
            y=756+51*i-112*((x-700)/621)**2+p.rng.uniform(-32,32)
            points.append((x,y))
        layer=polygon(*points,(1362,980),(60,980))
        p.add(['reed','patina','book'][i],layer)
        p.hatch('paper' if i==0 else 'reed',layer,(-26-28*i),10,2.35)
        for x,y in points[:-1]:
            if i<2:p.add('paper',sliver(x+4,y+12,x-44,y+77,9),layer)
    p.add('paper',box(77,878,1323,1050))
    for i in range(87):
        x=p.rng.uniform(240,1160)
        y=p.rng.uniform(883,1022)
        p.add('patina' if i%4 else 'amber',sliver(x,y,x+p.rng.uniform(-152,152),y,p.rng.uniform(1,5)))
    # Join two collections by an arched bridge. Leave a path of light under it.
    bridge=box(403,853,997,950)
    for x,r in [(700,95),(547,42),(853,42)]:
        bridge=bridge.difference(disk(x,949,r,r*.75))
    p.add('book',bridge)
    for x,r in [(700,95),(547,42),(853,42)]:
        a=r+10
        p.stroke('amber',oval(x,949,a,a*.75,181,359),4,bridge)
        for i in range(27):
            t=-pi+i*pi/27
            p.add('paper',sliver(x+(a+3)*cos(t),949+(a+3)*.75*sin(t),x+(a+18)*cos(t),949+(a+18)*.75*sin(t),3),bridge)
    p.add('book',box(381,831,1019,838))
    for x in range(400,1000,13):
        p.add('book',box(x,835,x+5,859))
    for j in [0,1]:
        p.compose(quay(bool(j)),1400*j,0,1-2*j,sy=1)
    return p


def book_edge():
    """The quay meets the river at the gutter of a book."""
    p=Print(1400,1120)
    def two(c,s,clip=None):p.add(c,both(s,700),clip)
    two('book',silhouette((56,867),(485,906,563,911,700,1006),(700,1101),
                         (402,1020,267,1031,40,969),(33,955)))
    two('amber',graver(path((52,952),(292,1022,488,1011,700,1087)),8,.69,.3,1))
    def leaf(d):
        return path((84-16*d,851+85*d),(263,908+86*d,557,890+110*d,700,1003+64*d),n=62)
    pages=polygon(*leaf(0),*leaf(1)[::-1])
    two('book',pages.buffer(5))
    two('paper',pages)
    for j in [1,2,3,4,5,6,7,8,9]:
        two('book',graver(leaf(j/10),4+(j%3)*1.3,.93,.15,.99))
    two('amber',graver(leaf(.37),6,.61,.5,.97))
    # A narrow ribbon hanging out of the gilt edges.
    p.add('book',polygon((945,970),(1014,962),(1035,1094),(991,1063),(958,1101)))
    p.add('rust',polygon((953,973),(1008,966),(1025,1077),(991,1052),(964,1084)))
    p.add('light',sliver(998,970,1012,1053,5))
    return p


def observatory():
    p=Print(1400,1120)
    f=firmament(p,700,593,566,sky='light')
    # A band of blue sky gilded at the horizon
    sky=disk(700,593,508).intersection(box(0,431,1400,864))
    p.add('reed',sky)
    p.rays('oat',sky,700,435,100,710,n=208,w=3,vary=160,taper=1)
    for i in range(33):
        y=490+8*i
        p.stroke('paper',[(0,y),(1400,y)],1.7+i*.056,sky)
    for j in range(66):
        x=p.rng.randint(193,1206)
        y=p.rng.randint(510,731)
        p.add('oat',sliver(x,y,x+p.rng.randint(29,130),y,4),sky)
    p.layers=[(ink,s.intersection(box(0,0,1400,934))) for ink,s in p.layers]
    p.add('book',box(134,592,1266,938))
    p.add('reed',box(145,592,1255,938))
    for y in range(596,741,8):
        p.stroke('paper',[(145,y),(1255,y)],2.1+2*(y-596)/140)
    for i in range(13):
        x=244+i*86
        p.add('oat',sliver(x,672,x+71,672,7),box(150,589,1252,760))
    for i in range(6):
        x=255+i*54
        y=690-6*abs(i-6)
        p.add('paper',sliver(x,y,x+36,y+79,3))
    # The star repeats the point of light between the owl's eyes.
    for s,w in [(93,4),(84,2)]:
        p.add('book',ring(700,203,s,s-w))
    p.add('book',disk(700,203,71))
    p.add('amber',star(700,203,97,122,inner=.23))
    p.add('paper',star(700,203,58,88,inner=.18))
    for i in range(4):
        a=pi*.25+pi*.5*i
        p.add('paper',sliver(700+54*cos(a),203+54*sin(a),700+22*cos(a),203+22*sin(a),8))
    b=the_banks()
    city=polygon((112,507),(1288,507),(1288,894),(700,1038),(112,894))
    p.compose(b,clip=city)
    for x,h,r in [(104,295,24),(136,211,18),(71,167,13),(1304,278,24),(1273,208,17),(1336,174,14)]:
        edge=polygon((x,898-h),(x-r,800),(x-r*.65,892),(x+r*.64,892),(x+r,811))
        p.add('book',edge)
        for i in range(4,30):
            y=898-h*(1-i/33)
            w=.46*r+.75*r*sin(i*.065)
            for s in [-1,1]:
                p.add('book',sliver(x,y,x+s*w*p.rng.uniform(.6,1.35),y-p.rng.uniform(23,57),w*1.45))
                if s*(x-660)<0:
                    p.add('amber' if i%3 else 'reed',sliver(x,y,x+s*w*.76,y-26,3.8))
        p.add('reed',sliver(x,808,x,898-h*.82,4))
    p.compose(keeper())
    p.compose(book_edge())
    return p
