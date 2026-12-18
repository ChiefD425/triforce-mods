Create `allocate.py` with `allocate(total, weights) -> list[int]`: split an integer amount in proportion to integer weights so the parts sum to `total` exactly. Stdlib only, and exact for arbitrarily large ints (no floats anywhere).
- Work on |total| and apply the sign at the end, so results are sign-symmetric: allocate(-100, [1,1,1]) == [-34, -33, -33].
- Largest-remainder method: each part starts at floor(|total| * w / sum(weights)); the units still left over are handed out one each to the parts with the largest fractional remainders; ties go to the lowest index.
- A part whose weight is 0 is always 0.
- Errors: empty weights, negative weight, or sum(weights) == 0 raise ValueError; a non-int total or weight (floats, and bools) raises TypeError.
Examples: allocate(100, [1,1,1]) == [34,33,33]; allocate(100, [1,2,3]) == [17,33,50]; allocate(2, [1,1,1,1]) == [1,1,0,0]; allocate(3, [0,1,1]) == [0,2,1]; allocate(0, [1,2]) == [0,0].
Add `test_allocate.py` (stdlib unittest) that passes. Touch no other files.
