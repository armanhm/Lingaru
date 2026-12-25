# The left side as the menu

> The lists that fold open inside the menu, and the search at its foot, were replaced on 25 December 2026: a place opens its pages in [a panel beside the menu](2026-12-25-glass-menu-and-scenes-design.md).

**Why.** On a wide screen the owner keeps the menu on the left, as a small rail, and wants more from that side: a menu that opens and closes, with the whole left side as liquid glass. Chosen on 24 December 2026 from three ideas drawn on the real first page (from the logo; full side closing to a strip; full side closing into the logo): the second. It replaces today's "Left" position. Bottom and Top stay as they are, and a phone keeps the menu at the bottom.

**Open.** One glass panel over the full height, 264 px wide, a small gap from the edges. From the top: the Lingaru wordmark with the language, and the button that closes; the five places; at the bottom, Search the dictionary.
- Under a place, its pages, the same ones and in the same order as on that place's own page for this learner (language, TCF target, exam mode). Only pages, not actions such as signing out.
- The place's name goes to its page; a small button beside it opens and closes its list. The place one is in is open to begin with.
- The page one is on is marked, and so is its place.

**Closed.** A strip of 72 px over the full height: L (to the first page), the five icons, the button that opens. The name of an icon appears on hover and on keyboard focus.

**Moving between the two.**
- The glass glides from one width to the other and the page moves with it, in about a quarter of a second. With reduced motion it is immediate.
- The device remembers how it was left, already in the first paint. It starts open.
- From 80rem the page sits beside the open menu. Between 64rem and 80rem the page keeps only the strip's room: the open menu lies over the page, and closes after a choice, on Escape and on a click beside it.
- On pages in focus (exercises, exams) the menu steps aside, as now.

**Rules.**
- One menu, one landmark; everything works by keyboard; the opening button says what it does and its state. Closing never loses the focus.
- On a low window the list scrolls inside the panel; the wordmark and the bottom row stay.
- Long names (French, 200% text) wrap, they are never cut.
- Every theme, day and night; the light that slides to the chosen place stays.
- `menu_position` keeps the value "left", so nobody's choice is lost.
