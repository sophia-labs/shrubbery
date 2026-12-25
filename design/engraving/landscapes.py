"""A town in the fold of a book, and the owl that holds the key."""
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


def fan(x,y,cx,cy,tx,ty,w,shade=5):
    """A feather, its shaft and the sharply cut barbs of the outer web."""
    path0=curve((x,y),(cx,cy),(tx,ty))
    outline=graver(path0,w,.75,.23,1)
    p=Print(1400,1120)
    add=p.add
    add('book',outline.buffer(5))
    add('paper',outline)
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
            if sign==1 or n%2:add('book',graver(q,shade if sign==1 else 2.3,1,.05,.76),outline)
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
        p.add('paper',a)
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
        p.add('paper',graver(c,8,1,.39,.97))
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
        two('paper',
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
    p.add('paper',silhouette((700,443),(675,467,694,502,700,510),(706,502,725,467,700,443)))
    p.hatch('book',silhouette((700,443),(706,502,725,467,700,510),(700,443)).union(polygon((700,443),(714,476),(700,510))),0,6,2.4,.2)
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
    p.add('book',catch.buffer(5))
    p.add('amber',catch)
    p.add('paper',box(x-82,y-7,x+84,y-3))
    p.add('paper',graver(oval(x1,y,37,37,126,303),5))
    p.add('book',sliver(x+119,y+12,x+179,y+13,5))
    p.add('paper',disk(x1,y,22))
    for a in [-109,99]:
        p.add('book',disk(x+a,y,13))
        p.add('paper',disk(x+a,y,7))
    for j in range(12):
        p.add('book',sliver(x-31+5*j,y+11,x-22+5*j,y+2,3.2))
    return p


def turned(p,angle,x,y,k,u,v):
    """The same cuts, turned about (x,y), reduced, and set down at (u,v)."""
    out=Print(p.width,p.height)
    for ink,s in p.layers:
        s=scale(rotate(s,angle,origin=(x,y)),k,k,origin=(x,y))
        out.layers.append((ink,translate(s,u-x,v-y)))
    return out


def vigil():
    """The owl holds the key."""
    p=Print(1400,1120)
    folded=turned(wing(),-124,600,470,.56,566,492)
    p.compose(folded)
    p.compose(folded,1400,0,-1,sy=1)
    tail=fan(684,640,684,770,674,862,46,shade=2.6)
    p.compose(tail)
    p.compose(tail,1400,0,-1,sy=1)
    p.add('book',box(655,690,745,734))
    def two(c,part,clip=None):p.add(c,both(part,700),clip)
    two('book',silhouette((643,649),(566,649,576,548,536,536),
                          (530,627,635,675,639,743),(676,734),(675,661)))
    body=both(silhouette((700,398),(572,335,499,492,544,592),
                         (591,697,688,702,700,724)),700)
    p.add('book',body.buffer(5))
    p.add('paper',body)
    for j in range(9):
        v=j*20
        for i in range(7-(max(0,j-4))):
            a=698-i*25-10*(j%2)
            y=558+v-14*i
            f=path((a-17,y-25),(a-15,y-11,a-7,y-9,a,y),
                   (a+3,y-11,a+11,y-13,a+14,y-29),n=5)
            two('book',graver(f,max(3,10-.95*j-i*.45),1),body)
    for j in range(4):
        a=j*11
        two('book',graver(path((557+a,465),(489+a,590,638,679-a*.5,690-a*.7,704-a)),5),body)
    for j in range(3):
        two('paper',graver(path((556+j*12,618),(598+j*14,650,613+9*j,683,615+j*9,735)),7))
    p.compose(frons())
    p.compose(key())
    for j in range(3):
        x,y=610+j*22,727-j%2*7
        t=silhouette((x+18,y),(x-1,y-20,x-18,y+16,x+2,y+40),
                     (x+3,y+22,x+9,y+8,x+18,y+7))
        two('book',t.buffer(5))
        two('paper',t)
    out=Print(900,900)
    out.compose(p,x=-700*1.1+450,y=-520*1.1+406,k=1.1)
    return out


def leaf(d):
    """One page of the open book, from its fore edge down into the gutter."""
    return path((84-16*d,851+85*d),(263,908+86*d,557,890+110*d,700,1003+64*d),n=62)


def ground(x,back=0):
    """Where a wall meets the page, behind the near edge of the leaf."""
    x=700-abs(x-700)
    q=leaf(0)
    y=q[0][1]
    for (a,b),(c,d) in zip(q,q[1:]):
        if a<=x<=c:y=b+(d-b)*(x-a)/(c-a)
    return y-66-back


def house(p,x,w,h,roof,steps=False,back=0,door=None,windows=0,night=False):
    """A town house in three weights. The light comes from the left."""
    a=x+w
    y=ground(x+w/2,back)
    e=y-h
    mid=x+w/2
    front=polygon((x,y),(x,e),(mid,e-roof),(a,e),(a,y))
    if steps:
        front=union([box(x,e,a,y)]+[box(x+i*w/9,e-(i+1)*roof/5,a-i*w/9,y) for i in range(5)])
    p.add('paper',front.buffer(5))
    if night:
        return house_night(p,front,x,w,y,e,roof,back,door,windows,night)
    if not back:
        # The shadow lies along the page and runs out.
        for j in range(5):
            p.add('book',sliver(a-4,y-1-j*5,a+w*(.62-.09*j),y+1-j*5,3.4))
        p.add('paper',front)
    p.hatch('book',front.intersection(box(a-w*.42,e-roof,a,y)),-47,5.8 if not back else 6.6,3.3 if not back else 2.4,.25)
    if back:
        p.rim('book',front,3,box(0,0,1400,y-8))
    else:
        p.rim('book',front,4.4)
    p.stroke('book',[(x,e),(a,e)],2.4)
    p.add('book',disk(mid,e-roof*.28,max(3,w*.085)))
    # Few windows, all on the lit side.
    for i in range(windows):
        u,v=x+w*(.2+.25*(i%2)),e+15+31*(i//2)
        p.add('book',box(u-4,v,u+4,v+15))
    if door:
        p.add('book',arch(x+w*door-7,y-27,14,27))


def house_night(p,front,x,w,y,e,roof,back,door,windows,night):
    """The same house with the lamp out. Its shade is the ground; its windows are lights."""
    mid=x+w/2
    low=box(0,0,1400,y-8 if back else 1400)
    p.rim('book',front,2 if back else 2.6,low)
    p.rim('book',front,3 if back else 5,box(0,0,mid,y-8))
    if night=='moon':
        lit=front.buffer(-4).intersection(box(x,e-roof,x+w*.44,y-34 if back else y))
        p.hatch('book',lit,-47,8.4,2 if not back else 1.6,.25)
    else:
        # The gable is turned to the sky, so its courses take a little light. The wall does not.
        n=round(roof/7)
        for j in range(1,n):
            t=(j+.3)/n
            a=mid-(w/2)*t
            p.add('book',sliver(a-3,e-roof+roof*t,a+w*t*(.30+.22*((j*3+int(x))%4)/3),e-roof+roof*t,3.4 if not back else 2.4),front)
    p.stroke('book',[(x,e),(x+w,e)],2)
    p.add('book',ring(mid,e-roof*.28,max(3.4,w*.085),max(3.4,w*.085)-1.7))
    for i in range(windows):
        u,v=x+w*(.2+.25*(i%2)),e+15+31*(i//2)
        pane=box(u-4.4,v-.5,u+4.4,v+15.5)
        if night=='moon':
            p.add('paper',pane.buffer(2.5))
            p.rim('book',pane,1.7)
        else:
            p.add('book',pane)
    if door:
        way=arch(x+w*door-7,y-27,14,27)
        p.add('paper',way.buffer(2.5))
        p.rim('book',way,1.8,box(0,0,1400,y))


def belfry(p,x,w,h,tip,back=14,night=False):
    """The first state's stone tower, its roof lit by the paper."""
    y=ground(x,back)
    top=y-h
    peak=top-tip
    left,right=x-w/2,x+w/2
    face=box(left,top,right,y)
    p.add('paper',face.buffer(5))
    if night:
        return belfry_night(p,face,x,w,y,top,peak,night)
    p.hatch('book',box(x+w*.15,top,right,y),-47,5.8,3.3,.25)
    p.rim('book',face,4,box(0,0,1400,y-20))
    # Eaves in shadow, then the roof.
    p.hatch('book',box(left,top,right,top+17),0,5,2.4,.2)
    roof=polygon((left-10,top),(x,peak),(right+10,top))
    p.add('paper',roof.buffer(3))
    p.add('book',polygon((x+w*.12,top),(x,peak),(right+10,top)))
    n=int(tip/8)
    for j in range(3,n):
        t=j/n
        v=peak+tip*t
        reach=(w/2+10)*t*(.5+.42*((j*5)%7)/7)
        p.add('book',sliver(x+w*.12*t-1,v,x-reach,v,4.4))
    p.rim('book',roof,4)
    p.stroke('book',[(x,peak),(x,peak-22)],3)
    p.add('book',disk(x,peak-18,5.4))
    window=arch(x-w*.17,top+30,w*.34,w*.52)
    p.add('book',window)
    p.stroke('paper',[(x,top+28),(x,top+30+w*.52)],2.4)
    p.stroke('book',[(left,top+44+w*.52),(right,top+44+w*.52)],2.4)


def belfry_night(p,face,x,w,y,top,peak,night):
    """The tower at night: its lit edge, the ridge of the roof, and the lamp in the belfry."""
    left,right=x-w/2,x+w/2
    low=box(0,0,1400,y-20)
    p.rim('book',face,2.6,low)
    p.rim('book',face,5,low.intersection(box(0,0,x-4,1400)))
    if night=='moon':
        p.hatch('book',box(left+4,top+18,x-w*.1,y-60),-47,8.4,2,.25)
    else:
        for j in range(int((y-top-30)/11)):
            v=top+28+11*j
            p.add('book',sliver(left,v,left+w*(.13+.09*((j*5)%7)/6),v,3))
    p.stroke('book',[(left,top+17),(right,top+17)],1.7)
    roof=polygon((left-10,top),(x,peak),(right+10,top))
    p.add('paper',roof.buffer(3))
    p.rim('book',roof,2.6)
    p.rim('book',roof,5,box(0,0,x,top-3))
    p.stroke('book',[(x,peak),(x+w*.12,top)],1.7)
    # A few courses of slate take the light at the lit eave.
    tip=top-peak
    n=int(tip/9)
    for j in range(2,n):
        t=j/n
        v=peak+tip*t
        a=x-(w/2+10)*t
        p.add('book',sliver(a,v,a+(x-a)*(.35+.45*((j*5)%7)/7),v,3.6),roof)
    p.stroke('book',[(x,peak),(x,peak-22)],2.4)
    p.add('book',disk(x,peak-18,4.6))
    window=arch(x-w*.17,top+30,w*.34,w*.52)
    p.add('paper',window.buffer(3))
    if night=='moon':
        p.rim('book',window,2)
        p.stroke('book',[(x,top+30),(x,top+30+w*.52)],1.7)
    else:
        p.add('book',window)
        p.stroke('paper',[(x,top+28),(x,top+30+w*.52)],2.4)
    p.stroke('book',[(left,top+44+w*.52),(right,top+44+w*.52)],1.7)


def bridge(p,night=False):
    """One arch from quay to quay."""
    arch_=oval(702,893,50,42,180,360,n=60)
    deck=path((612,858),(662,832,742,832,792,858))
    wall=polygon(*deck,(792,893),*arch_[::-1],(612,893))
    p.add('paper',wall.buffer(3))
    if not night:
        p.hatch('book',wall.intersection(box(736,800,770,888)),-47,7,2.3,.3)
        p.hatch('book',polygon(*arch_).intersection(box(640,840,760,866)),0,5.5,2.4,.2)
    p.stroke('book',oval(700,893,48,42,180,360,n=60) if night else arch_,2.4 if night else 3.8)
    p.add('book',graver(deck,6,1,.2,.8))
    for x in (-59,-40,-21,0,21,40,59):
        p.stroke('book',[(702+x,846-abs(x)*.03),(702+x,836+abs(x)*.12)],2.4)


def river(p,night=False):
    """Level under the arch, then down the gutter to the point of the fold."""
    edge=leaf(0)[-22:]
    left=path((652,893),(646,915,640,935,edge[8][0],edge[8][1]))
    # The channel it has cut between the two halves of the book.
    bank=path((edge[13][0],edge[13][1]),(676,984,683,1030,692,1096))
    water=both(polygon((700,893),*left,*edge[9:14],*bank,(700,1096)),700)
    p.add('paper',water)
    for j in range(9):
        y=903+7.4*j
        a,_,b,_=water.intersection(box(0,y-1,1400,y+1)).bounds
        w=b-a
        if not night:p.add('book',sliver(b-1,y,b-w*(.3+.2*((j*5)%4)/3),y,3.8),water)
        if j%3!=1:p.add('book',graver([(a+w*(.08+.05*(j%4)+.3*t/12),y+3) for t in range(13)],2.8),water)
        elif night:p.add('book',graver([(a+w*(.58+.03*j+.2*t/12),y+3) for t in range(13)],2.6),water)
    # The current. The lines sway together, then slip over the edge.
    for x,y,w in [(-9,985,3.2),(-3,962,3.6),(3,973,3.4),(9,951,3.6)]:
        c=curve((700+x*2.6-9,y),(700+x*1.6+13,y+34),(700+x*.9-9,1030),(700+x*.45,1088),n=50)
        p.add('book',graver(c,w,.9,.04,.97),water)
    p.add('book',graver(left,3.6,1,.2,.97))
    p.add('book',graver([(1400-x,v) for x,v in left],3.6,1,.2,.97))
    for q in (bank,[(1400-x,v) for x,v in bank]):
        p.add('book',graver(q,3.2 if night else 4.4,1,.15,.9))


def pages(p,night=False):
    """The page block, dark where it turns away at the fore edge and in the fold."""
    def two(c,s):p.add(c,both(s,700))
    deep=1.24
    if night:
        # The top leaf takes the light. Below it a few edges, and the board as a contour.
        two('book',graver(leaf(0),6.4,.75,.06,.98))
        for d,a,b,w in [(.13,0,49,3.2),(.27,4,36,3),(.40,0,54,3),(.54,7,42,2.8),(.68,0,50,2.8),(.82,3,33,2.6),(.97,0,55,2.6),(1.11,6,44,2.5)]:
            two('book',graver(leaf(d)[a:b],w,.8,.05,.98))
        two('book',graver(leaf(deep),3.4,.75,.06,.98))
        two('book',line([leaf(deep*j/20)[0] for j in range(21)],2.4))
        board=graver(path((36,972),(276,1046,508,1048,703,1115)),30,.62,.03,.88)
        whole=both(board,700)
        p.add('book',lamp(whole,2.2,0,2.4))
        return
    n=11
    for j in range(n+1):
        d=deep*j/n
        two('book',graver(leaf(d),6.4 if j==0 else 3.4+.5*(j%2),.75,.06,.98))
        if j==n:break
        # A shorter line between the long ones closes up each end.
        e=d+deep/n/2
        two('book',graver(leaf(e)[:15+(j*7)%11],3.4,.5,.1,1))
        two('book',graver(leaf(e)[41+(j*5)%9:],3,.8,.04,.95))
    end=[leaf(deep*j/20)[0] for j in range(21)]
    two('book',line(end,4.6))
    # The board carries it.
    two('book',graver(path((36,972),(276,1046,508,1048,703,1115)),30,.62,.03,.88))


def observatory(night=False):
    """A town rises out of an open book, and the river runs down the gutter.

    night is drawn to be reversed: True lights the windows, 'moon' the walls."""
    p=Print(1400,1200)
    pages(p,night)
    belfry(p,266,60,226,88,night=night)
    belfry(p,452,88,338,132,night=night)
    belfry(p,866,46,262,132,night=night)
    bridge(p,night)
    for row_ in [
        (508,52,196,56,0,16),(338,46,150,48,1,16),(938,52,166,58,0,16,None,2),(1081,48,142,44,1,16,None,2),
        (118,46,56,34,0,0,None,1),(182,54,96,40,1,0,None,2),(244,50,112,56,0,0,.3),(320,60,128,50,0,0,None,4),
        (382,50,104,40,1),(470,62,152,64,0,0,.34,2),(536,52,124,46,1,0,None,3),(592,44,84,48,0),
        (772,48,92,48,0,0,None,2),(822,60,144,46,1,0,.32,2),(886,52,112,60,0),(962,66,130,54,0,0,None,4),
        (1030,48,98,38,1,0,.3),(1110,56,84,50,0,0,None,2),
    ]:
        house(p,*row_,night=night)
    river(p,night)
    # The ribbon leaves the book between two leaves.
    slot=[(1400-x,y) for x,y in leaf(.44)]
    ribbon=polygon(*path((956,940),(957,1050,946,1100,962,1144)),(983,1122),*path((1006,1136),(992,1058,1000,1020,998,940)))
    ribbon=ribbon.intersection(polygon(*slot,(700,1200),(1400,1200)))
    p.add('paper',ribbon.buffer(3.5))
    p.add('rust',ribbon)
    p.stroke('book',slot,2.4 if night else 3.4,box(940,900,1014,1100))
    out=Print(1400,1120)
    out.compose(p,y=-176)
    return out
