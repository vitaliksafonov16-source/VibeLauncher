from PIL import Image, ImageDraw, ImageFont

SIZE = 256
img = Image.new("RGBA", (SIZE, SIZE), (15, 17, 21, 255))
d = ImageDraw.Draw(img)
d.rounded_rectangle((16, 16, 240, 240), radius=48, fill=(94, 234, 212, 255))
# Simple bold V using polygons for a crisp look without a font dependency.
d.polygon([(58, 68), (104, 68), (128, 155), (152, 68), (198, 68), (148, 196), (108, 196)], fill=(6, 42, 38, 255))
img.save("build/icon.png")
img.save("build/icon.ico", sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("icon written")
