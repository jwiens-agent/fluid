from PIL import Image
import glob
for s in ['light','dark']:
    fs=sorted(glob.glob(f'{s}-layout*.png'))
    ims=[Image.open(f) for f in fs]
    w,h=ims[0].size
    M=Image.new('RGB',(w*4,h*3))
    for i,im in enumerate(ims): M.paste(im,((i%4)*w,(i//4)*h))
    M.save(f'{s}-all12-montage.png'); print(s,len(ims),M.size)
