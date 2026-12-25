"""Smaller blocks, second state: one ink and the paper, and at most one spot of red."""
from cuts import *
from landscapes import arch, graver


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


def cranium(night=False):
    """Yorick, without his jaw. The light comes from the left.

    At night the plate is reversed, so the cavities are cut as contours."""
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
    nose=silhouette((280,284),(261,305,239,348,264,348),(280,327))
    two('book',nose)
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
    if night:
        for hole in [both(socket,cx),both(nose,cx)]:
            # Thin under the brow, fuller on the lower rim, or they look like spectacles.
            p.add('paper',move(hole.buffer(-2.2),-.5,-1.3).intersection(hole.buffer(-1.2)))
    # The suture.
    p.add('book',graver(path((275,131),(283,167),(259,176),(278,178),(273,206)),3))
    p.add('book',sliver(273,181,245,194,3))
    return p


def yorick(red=True,night=False):
    """The red line is in the long quarto only. night is drawn to be reversed."""
    p=Print(560,560)
    # The short quarto in limp vellum on the long one in calf: 1603 on 1604.
    p.compose(quarto(62,472,414,56,calf=True,red=red))
    p.compose(quarto(110,444,376,26))
    p.compose(cranium(night),-50.4,-38,1.18)
    return p


def envelope(w=404,h=224,line=5,seal=36,night=False):
    """A sealed letter: its edge, its folds, and very little else."""
    p=Print(w,h)
    u=w/2
    plate=box(7,7,w-7,h-7)
    if night:
        p.add('paper',plate.buffer(line*.4))
        p.add('book',lamp(plate,line*.9,line*.4,line*.4))
    else:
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


def moth_night():
    """The same moth on a dark ground: its black is the ground, its pale scales the light."""
    p=Print(620,400)
    swap={'book':'paper','paper':'book'}
    day=moth().layers
    whole=union([s for _,s in day])
    p.add('paper',whole.buffer(2))
    for ink,shape in day:
        p.add(swap[ink],shape)
    # The scallops of the hindwing, where neither forewing nor body covers them.
    body=disk(310,252,16,84).union(disk(310,224,22,43)).buffer(3.5)
    hind,front=day[0][1],next(s for ink,s in day[1:] if ink=='paper' and s.area>4e4)
    p.add('book',lamp(hind.buffer(-1),3.6,1.6,1.2).difference(front.union(body)))
    p.add('book',both(graver(path((306,193),(286,140,268,117,250,107)),5,.8,.3,.81).union(disk(251,106,5,8)),310).difference(disk(310,189,21)))
    return p


def field_post(night=False):
    """A moth has settled on a sealed letter."""
    p=Print(720,572)
    # The letter is mounted slightly askew under its visitor.
    for ink,shape in envelope(437,243,night=night).layers:
        p.add(ink,move(rotate(shape,-7,origin=(217,120)),146,292))
    visitor=[(c,move(rotate(s,10,origin=(310,228)),57,14,.965)) for c,s in (moth_night() if night else moth()).layers]
    # Its shadow is what says it has landed.
    body=union([s for _,s in visitor])
    sheet=move(rotate(box(12,12,372,231),-7,origin=(217,120)),146,292)
    if not night:p.hatch('book',move(body,10,15).intersection(sheet),-7,7,2.3,0)
    for c,s in visitor:
        p.add(c,s)
    return p


def spine(w,h,cut=0,rubric=False,night=False):
    """One binding, told from its neighbours by the direction of the graver."""
    p=Print(w,h)
    body=roundrect(0,0,w,h+20,8).intersection(box(0,0,w,h))
    if night:
        return spine_night(p,body,w,h,cut,rubric)
    p.add('book',body.buffer(2.2,join_style=2))
    if cut!=1:p.add('paper',body.buffer(-1.8))
    inner=body.buffer(-1.8)
    bands=[16,40,h-44,h-19]
    panel=box(0,bands[1]+6,w,bands[2]-3)
    if cut==0:
        # Rounded in the hand: short strokes run in from the shaded joint.
        for i in range(int(h/4.6)):
            y=4+i*4.6
            p.add('book',sliver(w,y,w*(.60+.10*sin(i*.9)),y,2.7),inner)
        p.add('paper',box(0,56,w,95),inner)
        p.add('book',box(0,60,w,91),inner)
        for j,k in enumerate([13,8,13]):p.add('paper',box(w/2-k,66.5+j*8,w/2+k,68.9+j*8))
    elif cut==1:
        # The one dark binding. The light is cut back out of it.
        for i in range(int(h/4.6)):
            y=4+i*4.6
            p.add('paper',sliver(4,y,w*(.27+.06*sin(i*1.1)),y,2.2),inner)
    elif cut==2:
        for i in range(7):
            x=w-5-i*5-i*i*.35
            p.add('book',box(x-1.5+i*.12,0,x+1.5-i*.12,h),inner)
    else:
        p.hatch('book',panel.intersection(box(w*.30,0,w,h)),52,6,2)
    for y in bands:
        p.add('paper',box(0,y-5,w,y+5),inner)
        p.add('book',box(0,y-4,w,y-1.5),inner)
        p.add('book',box(0,y+1.5,w,y+4),inner)
    if cut==1:
        for y in bands:p.add('book',box(0,y-1.6,w,y+1.6),inner)
    if rubric:
        p.add('paper',box(0,64,w,86),inner)
        p.add('book',box(0,64,w,66.5).union(box(0,83.5,w,86)),inner)
        p.add('rust',box(0,68.5,w,81.5),inner)
    return p


def spine_night(p,body,w,h,cut,rubric):
    """The graver crosses to the lit side of the round, in the same direction as by day."""
    p.add('paper',body.buffer(2.2,join_style=2))
    p.add('book',lamp(body,3,2.2,1.6))
    inner=body.buffer(-3)
    top,low=46,h-47
    if cut==0:
        for i in range(int(h/9.2)):
            y=6+i*9.2
            p.add('book',sliver(0,y,w*(.34+.10*sin(i*.9)),y,2.6),inner)
        p.add('paper',box(0,56,w,95),inner)
        p.add('book',box(0,60,w,61.8).union(box(0,89.2,w,91)),inner)
        for j,k in enumerate([13,8,13]):p.add('book',box(w/2-k,66.5+j*8,w/2+k,68.9+j*8))
    elif cut==1:
        # Still the dark one: the light that was cut out of it, and nothing else.
        for i in range(int(h/4.6)):
            y=4+i*4.6
            p.add('book',sliver(3,y,w*(.20+.06*sin(i*1.1)),y,2),inner)
    elif cut==2:
        for i in range(4):
            x=6+i*5.4+i*i*.7
            p.add('book',box(x-1.1+i*.1,0,x+1.1-i*.1,h),inner)
    else:
        p.hatch('book',box(0,top,w*.40,low).intersection(inner),52,8,1.9)
    for y in [16,40,h-44,h-19]:
        p.add('paper',box(0,y-5,w,y+5),inner)
        if cut==1:
            p.add('book',sliver(0,y,w,y,2.6),inner)
        else:
            p.add('book',box(0,y-3.6,w,y-1.8),inner)
            p.add('book',box(0,y+1.8,w,y+3.6),inner)
    if rubric:
        p.add('paper',box(0,64,w,86),inner)
        p.add('book',box(0,64,w,65.8).union(box(0,84.2,w,86)),inner)
        p.add('rust',box(0,68.5,w,81.5),body.buffer(-1.8))
    return p


def shelves(rubric=True,night=False):
    """Four books stand on a shelf, one leaning. night is drawn to be reversed."""
    p=Print(480,288)
    foot=250
    for x,y,w,cut in [(94,66,52,0),(151,24,62,1),(218,86,57,2)]:
        p.compose(spine(w,foot-y,cut,night=night),x,y)
    # The fourth rests on the corner of the third.
    a=radians(18)
    x=218+57+2+(foot-86)*sin(a)/cos(a)-.5
    h=196
    for c,s in spine(55,h,3,rubric,night).layers:
        p.add(c,move(rotate(s,-18,origin=(0,h)),x,foot-h-1.6))
    p.add('book',box(52,foot-.5,436,foot+2.5).union(both(sliver(53,foot+1,34,foot+1,3),244)))
    return p


def quill(night=False):
    p=Print(400,300)
    x0,y0=0,260
    shape=silhouette((33,225),(44,105,114,59,267,11),
        (179,65,227,180,33,225))
    p.add('paper',shape.buffer(5).union(polygon((-3,266),(3,232),(34,205),(44,218),(22,250))))
    p.add('book',lamp(shape,3.4,1.4,1.8) if night else shape.buffer(1.7))
    if not night:p.add('paper',shape.buffer(-1.7))
    rib=path((x0,y0),(132,79,172,89,267,11),n=45)
    for i in range(3,42):
        x,y=rib[i]
        p.add('book',graver(path((x-3,y),(x-10,y-50,x+80,y-123)),3.6),shape)
        # The under web is turned away: at night it is left to its edge.
        if not night:p.add('book',graver(path((x,y),(x+58,y-19,x+122,y-71)),3.9),shape)
    n=path((x0,y0),(132,79,172,89,267,11))
    p.add('paper',graver(n,12,.62,.30,1))
    p.add('book',graver(n,5.4,.75,.35,1))
    nib=polygon((0,260),(7,236),(33,212),(38,217),(19,245))
    p.add('book',lamp(nib,3.4,1,1) if night else nib)
    if not night:p.add('paper',sliver(19,234,6,251,2.4))
    return p


def facing(rubric='line',night=False):
    """A quill writes in an open book."""
    p=Print(480,288)
    pages=both(silhouette((240,176),(190,121,117,114,43,139),
                    (43,236),(117,211,190,218,240,262)),240)
    board=both(silhouette((240,270),(190,228,117,222,30,247),(30,150),(60,142),(240,190)),240)
    p.add('book',lamp(board,3.2,1.4,0) if night else board.buffer(2))
    p.add('paper',pages.buffer(3.5))
    p.add('book',pages.buffer(1.6))
    p.add('paper',pages.buffer(-1.6))
    # The fore-edges, leaf upon leaf.
    for j in range(0,6,2) if night else range(6):
        d=9+7*j+(7 if night else 0)
        p.add('book',both(graver(path((43,236-d),(117,211-d,190,218-d,240,262-d)),(3 if j<4 else 4) if night else 2.6 if j<5 else 4,1,.02,.99),240),pages)
    p.add('book',graver([(240,178),(240,220),(240,262)],5,.8,.1,.98))
    # Two lines and a part have been written. The page opposite is still bare.
    head=path((43,139),(117,114,190,121,240,176),n=80)
    for i,stop in enumerate([214,208,150]):
        a=[(x,y+14+i*12) for x,y in head if (95 if rubric=='S' else 62)<x<stop]
        red=rubric=='line' and i==0
        p.add('rust' if red else 'book',graver(a,5 if red else 3.2,1,.05,.95))
    if rubric=='S':
        p.add('rust',graver(path((86,146),(82,134,65,141,72,151),(78,157,92,157,86,166),(79,174,67,170,66,162)),8.4,1,.1,.9))
    for c,s in quill(night).layers:
        p.add(c,move(rotate(s,12,origin=(0,260)),156,165-260*.83,.83))
    return p


def graticule(cx,cy,r,pitch=22,roll=-20):
    """A globe seen square on. Gives the near part of any run of (lat, lon)."""
    a,b=radians(pitch),radians(roll)
    def near(places):
        runs,run=[],[]
        for lat,lon in places:
            f,l=radians(lat),radians(lon)
            x,y,z=cos(f)*sin(l),sin(f),cos(f)*cos(l)
            y,z=y*cos(a)-z*sin(a),y*sin(a)+z*cos(a)
            x,y=x*cos(b)-y*sin(b),x*sin(b)+y*cos(b)
            if z>=0:
                run.append((cx+r*x,cy-r*y))
            elif run:
                runs.append(run)
                run=[]
        return [q for q in runs+[run] if len(q)>2]
    return near


def meridian(dark=False):
    """Three points on a globe are joined by lines."""
    p=Print(480,288)
    cx,cy,r=240,144,112
    ground,line_=('book','paper') if dark else ('paper','book')
    near=graticule(cx,cy,r)
    globe=disk(cx,cy,r)
    # The contour swells away from the light.
    p.add('book',globe.buffer(2.4))
    p.add(ground,disk(cx-1,cy-.8,r-.9))
    for lon in range(-168,180,30):
        for q in near([(lat,lon) for lat in range(-88,89,2)]):
            p.add(line_,graver(q,2.6,1,.08,.92))
    for lat in (-60,-30,0,30,60):
        for q in near([(lat,lon) for lon in range(-250,111,2)]):
            p.add(line_,graver(q,2.6,1,.08,.92))
    shade=globe.difference(disk(cx-30,cy-26,r+4))
    if not dark:
        from math import asin,degrees
        for i in range(48):
            lat=22+degrees(asin(max(-1,-.985+i*.0405)))
            for q in near([(lat,lon) for lon in range(-250,111,2)]):
                p.add('book',graver(q,2.5,1,.04,.96),shade)
    # Great circles between three places.
    def vector(lat,lon):
        f,l=radians(lat),radians(lon)
        return cos(f)*sin(l),sin(f),cos(f)*cos(l)
    def place(v):
        from math import asin,atan2,degrees
        d=sqrt(sum(c*c for c in v))
        return degrees(asin(v[1]/d)),degrees(atan2(v[0],v[2]))
    towns=[(50,-38),(38,52),(-18,2)]
    for a,b in zip(towns,towns[1:]+towns[:1]):
        u,v=vector(*a),vector(*b)
        q=near([place([m+(n-m)*t/30 for m,n in zip(u,v)]) for t in range(31)])[0]
        p.stroke(ground,q,13)
        p.stroke(line_,q,5)
    for t in towns:
        x,y=near([t]*3)[0][0]
        p.add(ground,disk(x,y,15))
        p.add(line_,disk(x,y,10.5))
    return p


def cabinet():
    p=Print(1440,288)
    for i,draw in enumerate([shelves,facing,meridian]):
        p.compose(draw(),i*480,0)
    return p

def lyre(dark='bowl',red=False,night=False):
    """Seven strings and what holds them.

    They are ink until they cross into the bowl, and paper from there down.
    dark may also be 'field' (behind the strings) or None (line throughout)."""
    if night:return lyre_night()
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


def lyre_night():
    """The hollow of the bowl is the ground, and the strings are lit all the way down."""
    p=Print(540,430)
    def pair(c,s,clip=None):p.add(c,both(s,270),clip)
    def left(s):return s.union(mirror(s,270))
    branch=path((232,345),(74,247,163,156,126,85),(94,19,175,9,180,61),(181,87,136,87,147,56))
    bar=roundrect(128,101,284,13,5)
    p.add('book',lamp(bar,4,0,2))
    arms=left(graver(branch,41,.63,.38,.985)).buffer(1.4)
    p.add('paper',arms.buffer(2))
    p.add('book',lamp(arms,4.4,2,1.4))
    # The round of the near horn, where the light runs down it.
    out=[]
    for j in range(8,58):
        (x,y),(u,v)=branch[j-1],branch[j+1]
        d=((u-x)**2+(v-y)**2)**.5
        out.append((branch[j][0]-7*(v-y)/d,branch[j][1]+7*(u-x)/d))
    p.add('book',graver(out,4,.8),arms)
    pair('book',disk(152,58,6.5))
    bowl=left(silhouette((270,276),(216,289,192,230,154,236),
                         (108,244,131,369,253,391),(276,390)))
    p.add('paper',bowl.buffer(4))
    p.add('book',lamp(bowl.buffer(1),4.4,2,2))
    inset=left(silhouette((270,291),(201,303,191,240,149,254),
                          (133,277,163,358,270,372)))
    p.rim('book',inset,3.2)
    # By day this light was cut out of the black.
    for n in range(5):
        d=11*n
        p.add('book',graver(path((150+d,262+d*.40),(156+d,297,200+d*.6,352,262,369)),5-.5*n,.8),inset.buffer(-3))
    # The rims pass behind the strings. Left between them they would be a row of dots.
    p.add('paper',polygon((195,107),(345,107),(312,331),(228,331)),bowl.buffer(4))
    for i in range(-3,4):
        x=270+23*i
        s=[(x,107),(270+i*12,331)]
        w=4.6-.3*i
        p.stroke('book',s,w)
        p.add('book',disk(x,96,5))
        p.add('book',box(x-2,96,x+2,104))
    p.add('book',roundrect(224,326,92,6,3))
    foot=silhouette((246,393),(246,402,232,404,220,408),(320,408),(308,404,294,402,294,393))
    p.add('book',lamp(foot,4,1,0))
    return p


def swift_post(red='seal',night=False):
    """The return post. Nothing is in the sky but the way it came.

    At night the bird keeps its colours. The black of its back is the ground, with
    a lit edge; what the graver cut out of the black by day is drawn instead."""
    p=Print(788,370)
    pale,deep=('book','paper') if night else ('paper','book')
    def dark(shape,joined=None):
        if night:
            p.add('paper',shape)
            edge=lamp(shape,3.6,1.8,2.6)
            p.add('book',edge.difference(joined.buffer(-2)) if joined else edge)
        else:
            p.add('book',shape)
    for a in [path((398,262),(505,306,640,300,762,226)),path((436,292),(530,322,636,318,716,280))]:
        p.add('book',graver(a,3.6,.9))
    # Long fork of the tail.
    tail=silhouette((291,163),(379,124,464,166,705,74),
        (620,146,489,157,461,186),(509,195,593,236,638,264),
        (421,201,402,231,304,209))
    dark(tail)
    p.add(pale,graver(path((394,175),(535,145,594,142,678,91)),4.6 if night else 7))
    p.add(pale,graver(path((398,199),(458,182,539,217,589,243)),4.2 if night else 6))
    # Pointed near and far wing. Pale marks are cut along the vanes.
    upper=silhouette((277,161),(363,84,490,48,653,11),
        (588,56,565,68,538,77),(550,76,557,76,565,74),(496,108,475,113,456,115),
        (480,116),(422,135,380,155,327,179))
    dark(upper.buffer(2))
    for i in range(0,12,2 if night else 1):
        p.add(pale,graver(path((308,153),
               (377+i*4,112+i*6,542-i*9,70,654-i*15,7+i*9)),3.55),upper)
    fore=silhouette((244,159),(149,129,126,59,31,8),
        (152,29,300,46,360,172),(292,191))
    p.add('paper',fore.buffer(5))
    dark(fore.buffer(2))
    for i in range(11):
        p.add(pale,graver(path((355-i*9,153+i*3),
                       (261-i,62+i*8,168-i*4,57+i*3,26+i*10,9+i*7)),3.6 if night else 4.15),fore)
    side=silhouette((151,177),(189,171),(230,99,286,125,335,145),
                    (367,160,425,157,475,167),(418,199,358,254,280,230),
                    (235,216,212,182,151,177))
    dark(side.buffer(2.6),tail)
    p.add(pale,silhouette((209,179),(268,179,310,224,442,180),
                            (258,317,212,175,209,179)),side)
    throat=silhouette((202,174),(222,153,259,176,263,210),(223,212,208,181,202,174))
    if red=='throat':
        p.add('rust',throat)
    else:
        p.add(pale,throat)
        for j in range(7):
            p.add(deep,sliver(212+j*7.5,166+j*2+j*j*.35,220+j*6.6,190+j*3.2,4.2),throat)
    p.add(pale,disk(234,151,10))
    p.add(deep,disk(231.5,151,7) if night else disk(230,151,6))
    p.add(pale,graver(path((209,149),(233,121,267,147,291,146)),4))
    for j in range(8):
        p.add(deep,sliver(270+j*11,187+6*sin(j/3),310+j*6,238,4))
    dark(polygon((152,178),(192,167),(197,182)))
    p.add(pale,sliver(192,175,160,178,2))
    # Letter dangling from a silk tie.
    p.add('book',graver(path((164,180),(164,236),(203,266)),5,.8,.12,.95))
    for c,s in envelope(241,126,3.8,21,night).layers:
        if c=='rust' and red!='seal':c='book'
        p.add(c,move(rotate(s,10,origin=(100,33)),112,218))
    return p

def gate_leaf(night=False):
    """Left half of the portal: a pillar, and a leaf of the door standing open."""
    p=Print(960,592)
    foot,spring=528,240
    # Pillar
    shaft=box(262,spring,330,foot)
    p.add('book',shaft.buffer(2.5,join_style=2))
    p.add('paper',shaft.buffer(-2.5))
    for i in range(4 if night else 8):
        x=317-i*14 if night else 322-i*6.4-i*i*.24
        p.add('book',box(x-1.5,spring,x+1.5,foot) if night else box(x-2+i*.16,spring,x+2-i*.16,foot))
    for y,h,x0,x1 in [(spring,6,249,335),(spring+13,4,255,333),(foot-17,4,255,333),(foot-6,6,249,335)]:
        p.add('paper',box(x0-3,y-4,x1+3,y+h+4))
        p.add('book',box(x0,y,x1,y+h))
    # Closed, each leaf is half of the arch. Open, it still is.
    eye=384
    def at(u,y):return 242-188*u,eye+(y-eye)*(1+.19*u)
    rise=[(1-cos(i*pi/80),spring+2-150*sin(i*pi/80)) for i in range(41)]
    whole=polygon(*[at(u,y) for u,y in rise],at(1,foot),at(0,foot))
    p.add('book',whole.buffer(2.7,join_style=2))
    p.add('paper',whole.buffer(-2.7,join_style=2))
    rail=polygon(at(-.1,357),at(1.1,357),at(1.1,375),at(-.1,375))
    panels=whole.buffer(-17,join_style=2).difference(rail)
    p.add('book',panels.buffer(1.4,join_style=2))
    p.add('paper',panels.buffer(-1.8,join_style=2))
    # Boards, in shade at the hinge and catching the light at the free edge.
    if night:
        for i in range(60):
            y=10+i*10.4
            p.add('book',sliver(*at(1,y),*at(.80+.07*sin(i*1.3),y),3.6),panels)
    for i in range(0 if night else 120):
        y=10+i*5.2
        p.add('book',sliver(*at(0,y),*at(.47+.05*sin(i*1.3),y),4.8),panels)
    for u in (.29,.50,.71):
        p.add('book',line([at(u,60),at(u,560)],2.4),panels)
    return p


def gate(night=False):
    """The doors stand open and a reader climbs the steps."""
    p=Print(960,592)
    # The nearer the stair the lighter the line, so that the eye goes up.
    def edge(j):
        return 392+j*11+j*j*.62,(40+j*7+j*j*1.3 if j<9 else 262+(j-9)*44)
    def stair(j):
        y,x=edge(j)
        low=min(edge(j+1)[0],584)
        p.add('paper',box(480-x-3,y,480+x+3,low))
        p.add('book',box(480-x,y,480+x,y+3.5-j*.11))
        for u in (481.2-x,478.8+x) if j!=8 else ():p.add('book',box(u-1.2,y,u+1.2,low))
        # Shade under the nosing, drawn in from the far side.
        for i in range(2):
            v=y+5.6+i*4
            if v<low-3 and not night:p.add('book',sliver(480+x,v,480+x*(.32+i*.3),v,2.5))
    for j in range(9):stair(j)
    left=gate_leaf(night)
    p.compose(left)
    p.compose(left,960,0,-1,sy=1)
    for j in range(9,11):stair(j)
    # The arch: a ring of cut stones, shaded from within.
    cx,cy=480,240
    half=box(0,0,960,cy)
    for a,b in [(226,220.5),(209,206.4),(156,150)]:
        p.add('book',ring(cx,cy,a,b),half)
    for j in range(1,13):
        a=pi+j*pi/13
        c,s=cos(a),sin(a)
        p.stroke('book',[(cx+154*c,cy+154*s),(cx+207*c,cy+207*s)],3)
    for j in range(0 if night else 143):
        a=pi+(j+.5)*pi/143
        c,s=cos(a),sin(a)
        r=175+11*abs(sin(j*pi/11))
        p.add('book',sliver(cx+154*c,cy+154*s,cx+r*c,cy+r*s,3.4),half)
    # A reader on the steps, facing away.
    def reader(ink,shape):p.add(ink,move(scale(shape,1.18,1.18,origin=(474,418)),4,25))
    coat=silhouette((471,344),(455,351,463,356,450,394),(461,390),
                     (454,419),(467,417),(474,389),(474,415),(482,415),
                     (482,395),(494,396),(487,359,481,346,471,344))
    reader('paper',disk(474,337,10).union(coat).buffer(3))
    if night:
        for part in (coat,disk(474,337,10)):
            reader('paper',part)
            reader('book',lamp(part,2,5,1))
    else:
        reader('book',disk(474,337,10))
        reader('book',coat)
        reader('paper',sliver(457,392,469,352,3.4))
        reader('paper',sliver(472,410,472,382,6))
    reader('rust',polygon((482,349),(505,358),(524,347),(509,366),(481,358)))
    reader('rust',graver(path((461,345),(473,349,477,344,485,351)),8,.84,.35,.81))
    return p


def thread(night=False):
    """A fox follows a thread between four points.

    At night its dark points are left to the ground, inside a lit edge."""
    p=Print(840,328)
    def cut(c,*parts,edge=2.7):
        a=silhouette(*parts)
        if night:
            if edge:
                p.add('paper',a.buffer(edge))
                p.add('book',lamp(a.buffer(.6),4,1.4,2.2))
            return a
        if edge:p.add('book',a.buffer(edge))
        p.add(c,a.buffer(-edge) if edge else a)
        return a
    def nick(*pts,w=3,mask=None,c='book'):
        p.add(c,graver(path(*pts),w,1,.03,.97),mask)
    # The thread lies under the feet.
    line_=path((733,124),(820,131,827,174,765,212),
        (649,288,387,329,214,298),(132,282,54,203,24,241))[:-9]
    p.stroke('rust',line_,5.6)
    # The far legs in shadow.
    cut('book',(387,128),(369,184,340,183,319,206),(255,276),
        (212,270),(211,257,231,250,253,254),(263,202),(260,151),(297,121))
    cut('book',(468,142),(533,157),(584,251),(596,257),(611,248),
        (617,250,627,260,623,266),(583,279),(572,275),(528,224),(494,205))
    # The brush with a pale tip.
    tail=cut('paper',(344,111),(221,158,200,219,86,162),
        (42,139,17,94,9,45),(46,68,81,67,114,74),
        (196,86,262,153,333,87))
    cut('book',(13,52),(66,140,183,194,302,130),
        (268,164,198,214,94,171),(42,147,18,102,13,52),edge=0)
    for j in range(8):
        nick((74+7*j,82+6*j),
            (158,74+13*j,150,160+7*j,300,100+5*j),w=4.2,mask=tail)
    # The arched back and the upper thigh. Light muzzle and bib.
    fox=cut('paper',(304,127),(339,66,368,64,447,76),
        (528,89,573,56,605,58),
        (627,73,643,123,593,170),
        (527,245,436,174,398,175),
        (354,174,336,210,263,202),
        (183,239),(114,267),(103,261,108,246,121,242),
        (161,231),(214,190),(262,172,284,156,304,127))
    cut('book',(107,263),(116,244,127,242,148,234),(218,198),(183,231),
        (242,187),(230,216),(105,276),edge=0)
    # Hatch along the back, shorter toward the shoulder.
    spine=path((292,150),(330,74,368,70,447,80),(528,93,566,68,600,64),n=40)
    for i in range(2,56):
        x,y=spine[i]
        k=1-abs(i-24)/(60 if i<24 else 38)
        p.add('book',graver(path((x,y-6),(x+7,y+14*k,x+16,y+26*k),n=8),3.4,.8,.12,1),fox)
    for j in range(6):
        nick((263,204+j*4),(358,190,358,112+j*9,446-j*9,142+j*7),w=3.6,mask=fox)
    # A paw pulled forward.
    leg=cut('paper',(504,145),(532,92,559,144,600,157),
        (632,169,663,160,700,173),(776,198),
        (784,190,806,202,800,217),(765,217),(684,202),(610,207),
        (579,203,532,182,514,178))
    cut('book',(660,190),(698,176),(780,203),(801,204),(801,217),
        (641,205),(682,197),(642,190),edge=0)
    for i in range(0 if night else 12):
        p.add('book',sliver(540+i*9,194+min(i,5)*2,528+i*9,172+i*1.2,3),leg)
    p.add('paper',box(496,104,556,172).union(box(496,170,527,184)),fox.buffer(-2.7))
    nick((520,120),(499,142,504,168,534,184),w=5)
    for i,r in [(17,10),(51,12),(68,10),(-1,10)]:
        x,y=line_[i]
        p.add('paper',disk(x,y,r+4))
        p.add('rust',disk(x,y,r))
    # Pointed ears, mask, long nose.
    cut('book',(623,66),(667,14),(670,78))
    head=cut('paper',(546,104),(602,64),(569,11),(609,22,636,40,647,56),
        (672,57,687,79,705,108),(743,123),(735,137),
        (674,141),(573,174),(599,151),(545,154),(571,134),(529,140))
    cut('book',(553,102),(603,70),(578,20),
        (608,34,633,57,631,76),(598,92),edge=0)
    if night:
        # The fold of the near ear, and the brow.
        nick((596,92),(604,66,596,40,584,27),w=4)
        nick((630,88),(650,76,674,82,688,102),w=4)
    cut('book',(632,90),(650,81,673,86,687,104),
        (665,105,652,103,632,90),edge=0)
    p.add('book' if night else 'paper',disk(664,95,6,4) if not night else disk(664,95,9,5.4))
    p.add('paper' if night else 'book',disk(667,95,3,4))
    nick((687,127),(717,136,735,128),w=5)
    p.add('book',disk(736,125,12,9))
    if night:p.add('paper',disk(737.5,127,8.5,5.5))
    for j in range(0 if night else 9):p.add('book',sliver(644,103,563+j*4,111+j*4,3.1),head)
    return p




def orangery(rubric=True,night=False):
    """A glasshouse whose doorway is an open book.

    By day the doorway is dark so that the book is lit. By night everything is, but the book."""
    p=Print(820,336)
    def pair(c,form,m=None):
        p.add(c,both(form,410),m)
    ground=294
    # Three cypresses, not set out by rule.
    for x,y,w in [(64,118,27),(103,168,18),(752,104,29)]:
        tree=silhouette((x,y),(x+w*.48,y+35,x+w*1.43,227,x+w*.6,272),
            (x,290),(x-w*.6,272),(x-w*1.43,227,x-w*.48,y+35,x,y))
        p.add('paper',tree.buffer(4))
        if night:
            p.add('book',lamp(tree,3.2,1.8,.6))
            for j in range(int((250-y)/15)):
                v=y+30+j*15
                p.add('book',graver(path((x-1,v+11),(x-w*.3,v+7,x-w*.9,v-10),n=10),3.8,.6,.15,1),tree)
            p.add('book',sliver(x,ground,x,y+30,3.6))
            continue
        p.add('book',tree.buffer(.8))
        p.add('paper',tree.buffer(-1.8))
        # Dark away from the light; the sprays feather up from the stem.
        p.add('book',box(x,y,x+60,ground).intersection(tree))
        n=int((262-y)/6.5)
        for j in range(n):
            v=y+20+j*6.5
            k=.72+.28*sin(j*2.1)
            p.add('book',graver(path((x+1,v+11),(x-w*.3*k,v+7,x-w*.95*k,v-10),n=10),3.7,.6,.15,1),tree)
            if j%2:p.add('paper',graver(path((x+w*.25,v+6),(x+w*.5,v+3,x+w*.9,v-9),n=10),2.9,.9,.05,1),tree.buffer(-2.6))
        p.add('book',sliver(x,ground,x,y+4,5))
    # The wings: a glass roof over a run of windows.
    wing_=polygon((132,212),(214,150),(366,150),(366,ground),(132,ground))
    pair('paper',wing_.buffer(4))
    roof=polygon((132,212),(214,150),(366,150),(366,212))
    pair('book',roof.buffer(2.2,join_style=2))
    pair('paper',roof.buffer(-2,join_style=2))
    for i in range(1,9,2) if night else range(9):
        x=220+i*19
        pair('book',line([(x,148),(x-82+i*8,212)],2.8),both(roof,410))
    # The far wing is turned from the light.
    slope=box(410,152,700,212).intersection(mirror(roof,410))
    for i in range(0 if night else 9):
        x=600-i*19
        for j,k in enumerate([.98,.78,.5]):
            d=4.6+j*4.2
            u,v=x-d,148
            a,b=x+82-i*8-d*1.15,212
            p.add('book',sliver(a,b,a+(u-a)*k,b+(v-b)*k,2.7),slope)
    pair('book',box(126,210,366,213.6 if night else 216))
    pair('book',box(132,212,135,ground))
    for i in range(3):
        x=147+i*41
        w=arch(x,228,32,ground-228)
        pair('book',w.buffer(1.5))
        pair('paper',w.buffer(-1.5))
        pair('book',box(x+14.7,228,x+17.3,ground))
        pair('book',box(x,250,x+32,252.6))
    # Lantern and dome.
    p.add('book',arch(386,52,48,42))
    p.add('paper',arch(390,56,40,42))
    for x in (400,410,420):p.add('book',box(x-1.3,56,x+1.3,92))
    p.add('book',graver([(410,58),(410,36),(410,14)],7,.6,.3,1))
    dome=arch(278,92,264,140,124).intersection(box(268,80,552,200))
    p.add('paper',dome.buffer(5))
    p.add('book',dome.buffer(2.6))
    p.add('paper',dome.buffer(-2.4))
    for i in range(6):
        x=410-25.3*i
        rib=path((410,92),(410-i*18,93,x,137,x,200))
        pair('book',graver(rib,4.2,1,.1,.9) if i else box(408.6,92,411.4,200),dome)
    for j in range(2):
        p.stroke('book',path((262,170-j*38),(354,188-j*33,469,188-j*33,558,170-j*38)),2.8,dome)
    # Two bays stand in shade, on the side away from the light.
    def bay(i):return polygon(*path((410,92),(410+i*18,93,410+25.3*i,137,410+25.3*i,200)),(560,200),(560,92))
    for i in range(0 if night else 25):
        y=101+i*4.4
        p.add('book',box(410,y,560,y+1.7),dome.intersection(bay(4)))
        p.add('book',sliver(410+25.3*4,y+.8,410+25.3*(3.42-.004*i),y+.8,2.4),dome.intersection(bay(3)))
    p.add('paper',box(270,196,550,ground))
    p.add('book',box(270,196,550,199.6 if night else 202))
    p.add('book',box(276,208,544,210.6))
    for x in (278,336):pair('book',box(x-2,208,x+2,ground))
    for i in range(3):pair('book',box(291+i*14,214,293.4+i*14,ground))
    # The doorway is dark, so that the book is lit.
    door=arch(343,136,134,ground-136)
    p.add('paper',door.buffer(6))
    p.add('book',door.buffer(2.5))
    p.add('paper',door.buffer(-2.5))
    well=arch(353,146,114,ground-146)
    if not night:
        p.add('book',well)
        p.add('paper',arch(357,150,106,ground-150).intersection(box(300,100,500,200)))
    for j in range(1,8):
        a=pi+j*pi/8
        p.add('book',sliver(410+56*cos(a),203+56*sin(a),410,203,3.6 if night else 5),well)
    if not night:p.add('book',disk(410,203,13),box(300,100,500,203))
    cover=silhouette((358,214),(378,212,400,216,410,226),(410,292),(400,286,378,286,358,290))
    pair('rust' if rubric else 'paper',cover)
    page=silhouette((365,209),(384,206,402,211,410,222),(410,284),(400,277,384,277,365,281))
    deep,lit=('paper','book') if night else ('book','paper')
    pair(deep,page.buffer(2),both(cover,410).union(box(360,200,460,288)))
    pair(lit,page)
    p.add(deep,box(408.8,222,411.2,286))
    for i in range(5):
        pair(deep,graver(path((370,221+i*11),(384,218+i*11,398,221+i*11,405,228+i*11)),2.8,1,.08,.92))
    # Its steps are page edges.
    for i in range(4):
        w=70+i*17
        p.add('book',box(410-w,ground+i*8,410+w,ground+2.6+i*8))
    pair('book',box(44,ground-1,352,ground+1.6).union(sliver(45,ground+.3,20,ground+.3,2.6)))
    return p
