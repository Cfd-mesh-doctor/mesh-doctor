// SPDX-License-Identifier: GPL-3.0-or-later
// The gallery's sections and pictures, as docs/gallery.md lists them. The pictures are docs/images itself (the data
// guard allows pictures nowhere else); pictures.test.ts keeps the sections, their links and the captions equal to the doc's.
// Each render and chart has its dark twin beside it (<name>.dark.png, as the scripts' --dark makes it), which a dark
// page shows; the dashboard's screenshot has none.
import forcesDark from "../../../../docs/images/ahmed_forces_total.dark.png";
import forces from "../../../../docs/images/ahmed_forces_total.png";
import qRearDark from "../../../../docs/images/ahmed_Q20000_rear34.dark.png";
import qRear from "../../../../docs/images/ahmed_Q20000_rear34.png";
import qSideDark from "../../../../docs/images/ahmed_Q70000_side.dark.png";
import qSide from "../../../../docs/images/ahmed_Q70000_side.png";
import residualsDark from "../../../../docs/images/ahmed_residuals.dark.png";
import residuals from "../../../../docs/images/ahmed_residuals.png";
import cutCptDark from "../../../../docs/images/ahmed_c1_side_centre_Cpt.dark.png";
import cutCpt from "../../../../docs/images/ahmed_c1_side_centre_Cpt.png";
import cutUDark from "../../../../docs/images/ahmed_c1_side_centre_U.dark.png";
import cutU from "../../../../docs/images/ahmed_c1_side_centre_U.png";
import wakeCptDark from "../../../../docs/images/ahmed_c3_cross_wake_Cpt.dark.png";
import wakeCpt from "../../../../docs/images/ahmed_c3_cross_wake_Cpt.png";
import dashboard from "../../../../docs/images/meshdoctor.png";

export interface Picture {
  /** the file name in docs/images */
  file: string;
  src: string;
  /** its dark twin, the same picture on a dark background with light ink (darkTwin(file) in docs/images), for a dark
   * page; none for a screenshot */
  dark?: string;
  /** the doc's caption */
  alt: string;
  width: number;
  height: number;
}

export interface GallerySection {
  id: string;
  title: string;
  /** what made the pictures */
  tool: string;
  text: string;
  /** the page of this site for the doc the section links to, and what the link says */
  see?: { page: string; label: string };
  pictures: Picture[];
}

/** A picture's dark twin's file: <name>.dark.png beside <name>.png, as the scripts' --dark names it. */
export const darkTwin = (file: string) => file.replace(/\.png$/, ".dark.png");

const still = (file: string, src: string, alt: string, dark?: string): Picture =>
  ({ file, src, alt, width: 1280, height: 720, ...(dark ? { dark } : {}) });

export const GALLERY: GallerySection[] = [
  {
    id: "vortices",
    title: "Vortices",
    tool: "vortex_views.py",
    text: "Q-criterion iso-surfaces coloured by the streamwise vorticity (red clockwise seen from behind, blue anticlockwise).",
    pictures: [
      still("ahmed_Q20000_rear34.png", qRear, "Rear three-quarter view, Q = 20,000", qRearDark),
      still("ahmed_Q70000_side.png", qSide, "Side view, Q = 70,000", qSideDark),
    ],
  },
  {
    id: "cuts",
    title: "Cut planes",
    tool: "cut_views.py",
    text: "Planes from a JSON list (examples/ahmed-body/cuts.json), coloured by speed, Cp or total-pressure " +
      "coefficient Cp,t (1 = no losses, so dark areas are wakes and vortex cores).",
    pictures: [
      still("ahmed_c1_side_centre_U.png", cutU, "Speed on the centreline", cutUDark),
      still("ahmed_c1_side_centre_Cpt.png", cutCpt, "Total pressure on the centreline", cutCptDark),
      still("ahmed_c3_cross_wake_Cpt.png", wakeCpt, "Cross cut 0.2 m behind the base", wakeCptDark),
    ],
  },
  {
    id: "charts",
    title: "Convergence charts",
    tool: "plot_convergence.py",
    text: "Forces with the averaging window shaded, residuals on a log scale, and a summary table with the window " +
      "means and the drift between windows.",
    pictures: [
      still("ahmed_forces_total.png", forces, "Total drag and downforce (negative: the Ahmed body makes lift)",
        forcesDark),
      still("ahmed_residuals.png", residuals, "Residuals", residualsDark),
    ],
  },
  {
    id: "dashboard",
    title: "Dashboard",
    tool: "meshdoctor serve",
    text: "Live progress of a running case, Mesh Doctor repairs and the repair map.",
    see: { page: "/dashboard-tour", label: "dashboard tour" },
    pictures: [{ file: "meshdoctor.png", src: dashboard, alt: "Mesh Doctor page", width: 1400, height: 520 }],
  },
];
