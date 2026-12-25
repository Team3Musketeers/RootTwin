# Factory reference and measured CNC runs

## Use the two views

Start The Last Warning. Choose **Aisle** to see the production line at walking height. Select a station for an inspection view or choose **Line view** for the overview. Near-side fencing cuts away in station views. The overhead equipment and near wall cut away from above. The gold blocks in **Simulate a stop** are from the separate buffer simulation. Ordinary metal carriers and machine movements are illustrative. The layout is an original demonstration environment. It is not a plant survey or a safety design.

Choose **CNC lab** for a separate experiment viewer. Compare steel run 1 with run 6, select a signal, and move the time cursor. Use **Rotate** for a slow-motion mechanical illustration. The illustration is independent of the recording clock. **Shift replay** returns to your previous shift. Finish or skip a running replay before opening the lab. If a projection is open, first choose **Back to sensors**.

## Measurement provenance

[UC Berkeley BEST Lab, Milling Wear, hosted by NASA PCoE](https://data.nasa.gov/dataset/milling-wear). Experimental details are from the included documentation by Kai Goebel and Alice Agogino, tables 1 and 2 and the setup and acquisition sections. No affiliation or endorsement is implied.

- Two complete cases match depth of cut (1.5 mm) and feed (0.5 mm/revolution), with different workpiece materials. Case 1 has 17 cast iron runs and case 5 has 6 steel runs. These are experiments on a Matsuura MC-510V. They are unrelated to the six-station SimPy training and evaluation shifts.
- Four signal channels are displayed in recorded signal units. Each point is the maximum absolute recorded value in a non-overlapping 25-sample window at 250 Hz, rounded to five decimal places. Each included run has 9,000 samples per channel, giving 360 windows. The gray trace is the first run in that case, the yellow trace is the selected run. Neither line is an anomaly score.
- VB is measured flank wear in millimetres. Missing values in case 1 are preserved as null for runs 2, 3, 5 and 16. There is no interpolation. The data are an experimental comparison, not evidence of an industrial prediction rate.
- The illustrative detail view uses a 70 mm face mill with six inserts, 826 rpm at 1/40 speed and a 483 × 178 × 51 mm workpiece. Its tool holder and fixtures are original illustrative geometry. No tool motion or trajectories have been inferred from the channels.
- The software needs only the compact derived JSON for playback. To regenerate it from the [original ZIP](https://data.nasa.gov/docs/legacy/mill.zip), use Python with NumPy and SciPy and run `python scripts/import_milling.py path/to/mill.zip`. The script checks the input digest. The raw MATLAB file and PDF are excluded from the app.

## Physical references

| Element | Reference used in the scene |
|---|---|
| Conveyor | [Interroll RM 8210 product sheet](https://www.interroll.com/fileadmin/products/product_data/RM-8210-8212/RM8210_EN.pdf) · 50 mm rollers, 90 mm pitch and 840 mm nominal width |
| Pallet | [EPAL Euro pallet](https://www.epal-pallets.org/eu-en/load-carriers/epal-euro-pallet/) · 1,200 × 800 × 144 mm with 11 boards and 9 blocks in the storage area |
| Guarding | [Troax ST20 reference](https://www.troax.com/product/panel-st20/) · 20 × 100 mm mesh pattern, 2.2 m system height. Panels and openings are illustrative. |

## Offline art assets

[Poly Haven CC0 license](https://polyhaven.com/license) covers the local [concrete](https://polyhaven.com/a/hangar_concrete_floor), [blue metal](https://polyhaven.com/a/blue_metal_plate), [metal](https://polyhaven.com/a/metal_plate), [tool chest](https://polyhaven.com/a/metal_tool_chest), [welding cart](https://polyhaven.com/a/portable_welding_cart), [hand truck](https://polyhaven.com/a/hand_truck), [industrial cart](https://polyhaven.com/a/industrial_storage_cart) and [extinguisher](https://polyhaven.com/a/korean_fire_extinguisher_01). These files are available to the original twin as well. Existing CNC and robot meshes retain their notices under frontend/public/models. All required assets and derived readings load locally. The source links are optional.
