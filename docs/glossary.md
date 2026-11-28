# Glossary

The words a newcomer meets first in Mesh Doctor, each in a few plain sentences. Most of them link here from the place on a screen where they first come up.

## Mesh and cells

A mesh splits the space around your shape into small cells, often millions of them. OpenFOAM works out the flow in each cell and passes it from cell to cell across the faces they share, so badly shaped cells make its numbers wrong or stop a run. Mesh Doctor repairs bad cells inside the mesh: it moves mesh points, and collapses the few faces that moving points can't fix. Your CAD and meshing settings stay as they are.

## checkMesh

OpenFOAM's own check of a mesh's quality. It measures every face and cell, gives the worst value of each measure, such as the largest non-orthogonality, and counts the faces past OpenFOAM's limits. A repair runs it before and after, and the repair's verdict says which of its numbers got better or worse.

## Non-orthogonality

The angle between the line joining two neighbouring cells' centres and the face normal, the direction square to the face they share: 0° when that line crosses the face square on. The larger the angle, the less accurately the flow passes across that face, and the less stable the solver. OpenFOAM's usual limit is 65°.

## Skewness

How far the line joining two neighbouring cells' centres passes from the centre of the face they share, measured against the size of the cells. On a skewed face the values worked out at the face are less accurate. OpenFOAM's usual limit is 4.

## Volume ratio

The smaller of two neighbouring cells' volumes divided by the larger: 1 when they are the same size. A small ratio is a sudden jump in cell size, which costs accuracy. OpenFOAM's usual limit is 0.01.

## Residuals

How far the flow's equations still are from balancing. A steady run solves them over and over, one iteration at a time, and each pass changes the flow less: residuals that fall by several powers of ten, then level off, are a run settling down. A run's page draws them, on a log scale.

## Steady and transient runs

A steady run (RANS, the usual kind) looks for the flow averaged over time, and gets to it in iterations. A transient run follows the flow through time, one time step after another, so it shows the eddies that come and go, such as those behind a car; it costs far more. In Mesh Doctor a transient run starts from a steady run's result.

## The judge's verdict

The convergence judge reads a run's residuals and forces and says whether they have settled: converged; statistically steady, when the forces have settled but the residuals aren't low, so their averages are what to use; still converging; or not converged. A transient run gets a verdict of its own, as its forces are meant to swing. [How it works](how-it-works.md) gives the judge's thresholds.

## Plateau / oscillation

Why the judge calls a steady run not converged: its residuals have stopped falling while its forces still move, creeping along a plateau or swinging slowly up and down. A steady run that won't settle can be a flow that is unsteady in fact, such as a wing-tip vortex or a wake: a transient run is then the way on, and a transient plan says what it would take.

## DDES and URANS

The two kinds of transient run Mesh Doctor makes. DDES (delayed detached-eddy simulation) works as a steady model next to the walls and follows the wake's large eddies themselves, so it needs a small time step: a largest Courant number of about 1. URANS (unsteady RANS) runs the steady run's own model in time, which follows the flow's slow swings but not its eddies, so it can take a larger Courant number, up to 20, and costs far less.

## Courant number

How many cells the flow crosses in one time step: its speed times the time step, divided by the cell's size. A transient run sets its time step so that the largest Courant number anywhere in the mesh stays at the value you give, so the small cells where the flow is fast set it; a transient plan says which cells those are.

## Averaging window

The stretch of a run whose forces are averaged for its results: by default the judge's, the last part of a steady run or a transient run's from when its forces settled. On a case's results you can type another window, or drag the edges of the shaded part on its charts.
