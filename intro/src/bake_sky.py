from scene import *
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
sky_bake(f"{GEO}/sky.exr")
