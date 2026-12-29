"""Extract the Reachy visual transforms from the unmodified URDF for the browser.

Run once after replacing the source assets. No additional Python packages needed.
"""
from pathlib import Path
import json
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
folder = ROOT / 'public/reachy'
urdf = ET.parse(folder / 'robot_no_collision.urdf')
kinematics = json.loads((folder / 'kinematics_data.json').read_text())


def values(node, attribute):
    return list(map(float, node.get(attribute).split()))


def origin(item):
    node = item.find('origin')
    return values(node, 'xyz') + values(node, 'rpy')


joints = {
    item.get('name'): dict(link=item.find('child').get('link'), origin=origin(item))
    for item in urdf.findall('joint')
}
visuals = {}
for link in urdf.findall('link'):
    for v in link.findall('visual'):
        shape = v.find('geometry/mesh')
        if shape is None:  # Empty dummy torso frame
            continue
        name = Path(shape.get('filename')).name
        assert (folder / 'assets' / name).is_file()
        visuals.setdefault(name, []).append(dict(
            link=link.get('name'), origin=origin(v),
            rgb=values(v.find('material/color'), 'rgba')[:3],
        ))
rig = dict(joints=joints, visuals=visuals,
           offset=kinematics['head_z_offset'], length=kinematics['rod_length'],
           solutions=[1 if m['solution'] else -1 for m in kinematics['motors']])
(ROOT / 'src/robot/rig.json').write_text(json.dumps(rig, separators=(',', ':')) + '\n')
print(len(visuals), 'meshes,', sum(map(len, visuals.values())), 'visuals')
