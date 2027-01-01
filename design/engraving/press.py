"""Dry impressions. Lay each colour using the largest nib that fits.

Only Brush.touch deposits pigment. The plate plan stores integer station
numbers, big enough to choose a tool without inspecting the paint below.
All brushes are charged and every touch is taped on the Goo studio bench.
"""
from scipy.ndimage import distance_transform_edt
import shapely
import numpy as np
import math


def template(drawing):
    # Cut each separation in order, reserving intersections for the top plate.
    names = ['paper'] + sorted({a for a,_ in drawing.layers} - {'paper'})
    ids = np.zeros((drawing.height, drawing.width),dtype='uint8')
    for name,shape in drawing.layers:
        if shape.is_empty:
            continue
        x,y,u,v = shape.bounds
        a,b = max(math.floor(x),0),max(math.floor(y),0)
        c,d = min(math.ceil(u),drawing.width),min(math.ceil(v),drawing.height)
        if a>=c or b>=d:
            continue
        shapely.prepare(shape)
        inside = shapely.contains_xy(shape, np.arange(a,c)+.5, (np.arange(b,d)+.5)[:,None])
        ids[b:d,a:c][inside] = names.index(name)
    return ids,names


def impress(cv,Brush,plate):
    ids,names = template(plate)
    assert ids.shape == (cv.H, cv.W)
    touched = 0
    jitter = np.random.default_rng(1857)
    for layer,name in enumerate(names[1:],1):
        pigment,depth=FORMULAE[name]
        area=ids==layer
        if not area.any():
            continue
        padded=np.pad(area,1,constant_values=True)
        distances=distance_transform_edt(padded)[1:-1,1:-1]
        needed=area.copy()
        # A soft oval impression. Place a row of touching ovals, then
        # the next size down, ending with a graver for the finest cuts.
        for radius in (40,20,10,5,2.8,1.8,1.22,.53):
            minor=radius*.55+.8
            nx=max(1,round(.76*minor))
            ny=max(1,round(.76*radius))
            candidates=needed[::ny,::nx] & (distances[::ny,::nx]>=max(minor,radius)*.91)
            ys,xs=np.where(candidates)
            if len(xs)==0:
                continue
            nib=fill_brush(cv,Brush,2*radius,pigment,1600000)
            cy,cx=math.ceil(radius),math.ceil(minor)
            for j,i in zip(ys*ny,xs*nx):
                y,x=int(j),int(i)
                # Modulate the pressure along the stroke. Keep broad passages
                # of colour quiet. The exposed stock forms the light areas.
                ink=DEPTHS[depth]
                nib.touch(x+.5,y+.5,1.,0.,float(jitter.uniform(.965,1.)),ink)
                touched+=1
                if touched%10000==0:
                    cv.step()
            below=np.zeros_like(needed)
            below[ys*ny,xs*nx]=True
            # Determine which planned cuts are sufficiently impressed.
            if nx==ny==1:
                needed[ys,xs]=False
            else:
                rem=distance_transform_edt(~below, sampling=(1/radius,1/minor))
                needed[rem<=.54]=False
        assert not np.any(needed)
        print('Separation',name,'through impression',touched,flush=True)
    cv.step()
