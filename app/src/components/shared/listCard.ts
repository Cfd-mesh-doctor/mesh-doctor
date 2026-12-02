// SPDX-License-Identifier: GPL-3.0-or-later
// A list's row on a phone as a card that opens as a whole, as the Jobs screen's: a finger can tap anywhere on it, not
// just on its name (17 to 20 px tall, under the 24 px WCAG 2.5.8 asks for). The name's link stretches over the card
// with its ::after, so a screen reader still meets one link, named as before; from Tailwind's sm up (usePhone's width)
// the row is as it was.

/** A card in a list that shows only on a phone (usePhone): the box its link stretches over, shaded under the pointer
 *  as the Jobs screen's cards are. */
export const PHONE_CARD = "relative px-4 py-3.5 transition-colors hover:bg-surface-2/50";

/** A row of a list that shows at every width, which opens as a whole on a phone. */
export const OPENS_ON_PHONE = "max-sm:relative";

/** The row's or card's one link: on a phone, its ::after covers the card. A button in the card that does something
 *  else sits above it (`relative`), as does the case its line names, a link to the case's page (CaseName.tsx). */
export const CARD_LINK = "max-sm:after:absolute max-sm:after:inset-0";
