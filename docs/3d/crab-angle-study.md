# Interpolating crab steps

Keep the recorded library. A two-clip reconstruction reduced sliding at
37.5° but introduced shoe collisions just below that angle. Between 90° and
105° the crossing foot changes from in front to behind. Averaging those
tracks takes the legs through each other.

## Left crab at 8 to 5

I sampled the neutral average body at 30 samples per count over two counts.
For each sample, I rotated each source ankle offset into the requested travel
direction, averaged the offsets, and translated the heel and ball with the
ankle. I averaged the knee hints and used the live change rig's two-bone
solver to pose the legs. No angle-specific adjustments were made.

For the first test, only 30° and 60° supplied the motion. The 45° recording
served as the reference afterward. Ankle error is the distance between
matching joints at matching times across both legs. Each pair below gives
the recording first and the reconstruction second, except for the error
column.

| Size | Ankle error, RMS / peak (in) | Sole travel (in) | Knee bend (degrees)   | Frames with shoe overlap |
| ---- | ---------------------------- | ---------------- | --------------------- | ------------------------ |
| h090 | 1.21 / 2.48                  | 0.18 / 0.18      | 11.5–52.3 / 11.0–51.8 | 3 / 2                    |
| h100 | 1.34 / 2.36                  | 0.17 / 0.17      | 11.5–51.1 / 10.8–50.4 | 3 / 3                    |
| h110 | 1.43 / 3.15                  | 0.16 / 0.17      | 11.5–49.8 / 10.8–48.9 | 3 / 2                    |

Both versions opened left and crossed right in front. The first crossing
came one or two frames later in the reconstruction. The second matched.
The largest change in knee bend per frame fell from 7.0° to 6.3° across
the three sizes. Hip height varied by less than 0.001 in and the hips stayed
square. Sampling all 60 poses in reverse order produced identical local
positions and rotations for both reconstructed angles at all three sizes.

## Between recordings

At 37.5° the current choice depends on floating-point rounding. A step of
22.5 in calculated with sine and cosine selected 45°. The reconstruction
used 30° and 45°. Rail width here means one ankle's peak-to-peak movement
perpendicular to travel, taking the worse foot.

| Size | Sole travel, today / rebuilt (in) | Rail width, today / rebuilt (in) | Frames with shoe overlap, today / rebuilt |
| ---- | --------------------------------- | -------------------------------- | ----------------------------------------- |
| h090 | 2.08 / 0.18                       | 2.43 / 0.44                      | 3 / 1                                     |
| h100 | 2.10 / 0.17                       | 2.81 / 0.49                      | 3 / 1                                     |
| h110 | 2.12 / 0.16                       | 3.17 / 0.54                      | 3 / 2                                     |

Sole travel is the mean horizontal path length of a fixed sole vertex per
foot over frames 0–21 after touchdown. I chose the lowest vertex at frame
10 and added the body's straight travel. This common window excludes
release. Shoe overlap counts frames where triangles on opposite shoes
intersect, using triangles entirely below 4.13 in in the unscaled bind pose.
These are offline skinned samples of steady loops. They exclude transitions,
renderer blending, and other body shapes.

At 37.49° the planner selects 30°, which had zero overlapping frames at all
sizes. The reconstruction introduced one at h090 and h100 and two at h110.
At 97.5° minimum knee separation fell to 0.87, 0.64 and 0.65 in respectively.
At h100 the 90° and 105° sources kept the knees at least 3.47 and 3.72 in
apart. A future approach needs to choose a crossing order before solving
the tracks and check shoe clearance throughout the swing.

## Cost

The prototype took 11–23 ms per 60-sample loop in one local run, including
source sampling and retargeting, excluding loading, skinning and baking.
A baked loop would need 61 rows × 24 bones including the prop × 64 bytes,
or 91.5 KiB before texture padding. A live slot holds only 31 rows.
The experiment added no runtime rows or slots and left the 160 MiB web and
256 MiB desktop budgets unchanged.
