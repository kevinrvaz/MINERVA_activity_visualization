# Reachy Mini model assets

Copied from the local checkout of https://github.com/pollen-robotics/reachy_mini
at HEAD `bae7844f36cd98358a35d965aa0e19e8419cb680` (working-tree contents).

Included: `robot_no_collision.urdf`, its 41 referenced STL meshes, and
`kinematics_data.json`. Original files are unchanged. The upstream Apache-2.0
license is included in `LICENSE`. The viewer creates its visualization-specific
URDF changes in a temporary directory at runtime.

## MINERVA Brain integration

The preceding notice describes the original Python viewer. MINERVA Brain
preserves those assets and uses a precomputed index of the visual transforms
and joint geometry. The browser renders the original meshes with new
materials and solves the link positions for each simulated pose.
