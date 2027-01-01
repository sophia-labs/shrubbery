"""An owl's face, pale on a dark square. The amber is the eyes alone."""
from cuts import *


def owl(detail=3, field='book', gild='amber', background=True):
    p=Print(1024,1024)
    add=p.add
    ivory='paper'
    tiny=detail==0
    cuts=detail>=2
    fine=detail>=3
    if background:add(field,p.field)
    def two(colour,shape,clip=None):
        add(colour,both(shape),clip)

    x,y=(309,484) if tiny else (309,476)
    r=173 if tiny else 164
    # White face, drawn down to a point.
    cheeks=silhouette((512,419),(412,275,253,285,102,221),
              (153,385,61,546,231,661),(310,714,439,732,512,848))
    if tiny:
        cheeks=silhouette((512,429),(398,247,207,297,52,182),
                         (102,309,52,505,119,622),(182,740,357,767,512,889))
    two(ivory,cheeks)
    eye=disk(x,y,r)
    two(field,eye)
    iris=128 if tiny else (126 if not cuts else 127)
    two(gild,disk(x,y,iris))
    if fine:
        for i in range(36):
            a=tau*(i+.5)/36
            reach=89+(i%3)*6
            two(field,sliver(x+121*cos(a),y+121*sin(a),x+reach*cos(a),y+reach*sin(a),6))
    two(field,disk(x,y,79 if tiny else 77))
    # A shared source of light, high to the right.
    if not tiny:
        for u in (x,1024-x):
            add(ivory,disk(u+27,y-29,19 if cuts else 25))

    # One long brow forms the ears.
    tip=(83,187) if not tiny else (52,177)
    top=(tip,(292,245,423,231,512,410))
    brow=silhouette(*top,(512,464),(447,371,404,327,297,301),
                    (193,277,118,250,tip[0],tip[1]))
    if tiny:brow=silhouette(tip,(292,251,393,234,512,401),(512,468),(361,276,226,382,52,177))
    united=both(brow)
    add(field,united.buffer(22 if tiny else 17))
    add(ivory,united)
    if cuts:
        for j in range(3 if fine else 1):
            a=j*(16 if fine else 26)
            s1=path((145+a,221+a*.5),(239+a,262+a*.42,397-a*.2,252+a*1.07,470-a*.24,381+a*.34))
            s2=path((145+a,221+a*.5),(239+a,269+a*.42,397-a*.2,257+a*1.07,470-a*.24,381+a*.34))
            two(field,polygon(*s1,*s2[::-1]) if fine else line(s1,8),united.buffer(-8))

    # Pen nib. A dark little bridge keeps it clear of the eyes.
    if tiny:
        add(field,polygon((512,455),(548,466),(578,505),(604,588),(512,760),(420,588),(446,505),(476,466)))
    else:
        add(field,polygon((512,464),(575,537),(587,570),(512,709),(437,570),(449,537)))
        add(ivory,polygon((512,495),(565,570),(512,660),(459,570)))
        if fine:
            half=polygon((512,495),(565,570),(512,660))
            for j in range(9):
                v=516+j*16
                add(field,sliver(570,v-9,512,v+5,7),half)

    if cuts:
        # The engraver tapers both ends rather than clipping a ruled hatch.
        for j in range(5 if fine else 1):
            a=j*12 if fine else 40
            b=path((171+5*j,611-a*.13),(232+a,697-a*.8,418-a*.3,706-a,499,805-a))
            c=path((171+5*j,611-a*.13),(232+a,(688 if fine else 682)-a*.8,418-a*.3,(698 if fine else 692)-a,499,805-a))
            two(field,polygon(*b,*c[::-1]))
        if fine:
            for i in range(5):
                a=i*12
                two(field,sliver(422-a,612+a*.64,447-a*.59,675+a*.05,6.6))
    if tiny:
        add(ivory,star(512,171,113,128,inner=.37))
    else:
        add(ivory,star(512,204,100,126,inner=.25))
    if not tiny:
        # Without the gilt leaves the face sits lower in its square.
        p.layers=[(ink,part if part.equals(p.field) else move(part,0,44)) for ink,part in p.layers]
    return p


def square(px=1024,detail=3):
    p=Print(px,px)
    p.compose(owl(detail),k=px/1024)
    return p
