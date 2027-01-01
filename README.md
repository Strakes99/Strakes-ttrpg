# Strakes TTRPG

A toolkit for game masters who run tabletop RPGs from Obsidian:

- **Maps** — interactive image maps with markers, zones, layers, curved routes with distances and travel times, shortest and fastest paths, portals/stairs and a fog of war. Show them to your players, with what they can see under your control, and point or draw on them live.
- **Player screen** — a separate window for your second monitor or projector that shows notes, sections, selections, images and maps to your players.
- **Initiative tracker** — turns, rounds, hit points (including temporary HP), conditions with durations and saves, combatants linked to their statblocks or character sheets, saved encounters with their notes and maps, undo for everything, and a portrait "cards" view for the player screen.
- **Statblocks** — D&D 5e creature statblocks as notes, drawn with templates you can edit (2024, 2014 and card styles built in), with a form editor, use checkboxes and JSON import.
- **Player characters** — character sheets as notes, made with the same form and templates: classes, prepared spells, class options, spell and weapon tables, and hit points and uses shared with the initiative tracker.
- **Spells** — D&D 5e spells as notes, drawn with the same editable templates (2024, 2014, compact and card styles built in), with a form editor, JSON import, a spell base, and spell suggestions and links in statblocks.
- **Weapons and armor** — the SRD 5.2 weapons and armor with their properties and masteries, editable and extendable in the settings, with cards, and armor that sets a statblock's AC.
- **Links** — `{@condition Grappled}`, `{@creature Goblin}`, `{@spell Fireball}`, `{@weapon Longsword}` and `{@armor Chain Mail}` in any note, with a preview card of the condition, spell, weapon or armor, or the creature's statblock; suggested as you type, colored by kind and kept up to date when a note is renamed.

> The interface is available in **English** and **Spanish** and follows Obsidian's display language: Spanish when Obsidian is set to Spanish, English for every other language. Want it in your language? See [Translations](#translations).

Desktop only (it uses a pop-out window for the player screen). Requires Obsidian 1.13.0 or later.

---

## Player screen

- **Open** it with the ribbon icon or the command *Open player screen*. It opens in its own window: drag it to your second monitor or projector.
- **Send content**: right-click a note, image or map → *Send to players*, or use the commands to send:
  - the active note, image or map;
  - the section under the cursor (the heading the cursor is in), also from the editor's right-click menu; in reading view, right-click its heading;
  - the selected text;
  - an image from your vault.
- **Note titles and live updates**: a whole note is shown with its title, like the inline title in Obsidian. Shown notes and sections update live while you edit them; if the heading of a shown section is renamed or deleted, the screen is cleared and you get a notice.
- **Clear** the screen with the *Clear the screen* button (bottom-right, visible on hover) or the command *Clear player screen*. Closing its window clears it too; sending anything opens it again.
- **Images** are scaled to fill the screen without being distorted or cropped.
- **Maps** fill the screen behind the initiative, showing only what you marked as visible to players (see *Maps on the player screen* below).
- **Fullscreen**: double-click the screen, or use the button in the bottom-right corner (visible on hover).

## Initiative tracker

Opens in the right sidebar.

- **Header**: the button that shows or hides the initiative to the players, the round, next/previous turn, **+** (shows or hides the form to add combatants), **mass conditions**, **undo / redo**, the encounters button, the turn statblock, the notice history, the **lock** and a menu with *Add note or map…*, *Restart combat (round 1)*, *Remove defeated enemies*, *Remove enemies (keep PCs and allies)* and *Clear all*.
- **Lock**: the tracker always opens locked, so nothing changes by accident (handy on small screens). Locked, you can add combatants, type the initiative of whoever has none, change HP with the quick field, add and remove conditions, hide combatants, remove defeated enemies and pass or give turns; everything else about the combatants is read-only, the row menu is hidden, and removing all the enemies, clearing the combat or replacing it with an encounter asks you to unlock it first. Click the padlock to unlock it.
- **Undo / redo** revert or restore any change to the combat: damage, healing, conditions, turns, added combatants, a loaded encounter, removing enemies… One action is one step. They last until Obsidian closes. Ctrl/Cmd+Z and Ctrl+Y (Cmd+Shift+Z on Mac) work here too, as in the encounters, maps, forms and template editor; the commands *Undo* and *Redo* let you pick other hotkeys.
- **Adding combatants** (the **+** button; the form stays open to add several in a row):
  - Initiative accepts a fixed number (`15`), a modifier (`+3` rolls 1d20+3), dice (`d20+2`, `2d6-1`) or nothing (1d20).
  - **Quantity**: 3 adds Goblin 1, 2 and 3, each with its own roll. The numbering continues after the ones already in the combat.
  - **Statblocks**: the name field suggests your statblock notes; picking one links it. The scroll button picks a statblock with a different name ("Strahd" with a Vampire statblock); once one is linked, it lets you view, edit, change or remove it. Empty HP and initiative take the statblock's average HP and roll 1d20 + its initiative modifier, shown as placeholders. The portrait is remembered per statblock.
  - **AC**: empty takes the statblock's AC, shown as a placeholder.
  - **PC/Ally** (person icon) clears itself after each addition, and is ticked for you when you pick a player character's sheet; **Hidden** (screen icon, next to the initiative) hides a combatant from the player screen.
- **Rows**: portrait, statblock, name, initiative, the screen icon (shown to or hidden from the players) and a menu; then HP, the quick HP field, the AC and the conditions button; and the condition icons, only when there are any. Click the colored line on the left of a row to give that combatant the turn. The list keeps its scroll position when something changes.
- **Armor Class**: each row has an AC field. Empty, it shows the statblock's AC (and follows it if the statblock changes); a typed AC stays until you change it (e.g. for *Shield*). Players don't see it.
- **Linked statblocks**:
  - The scroll button on a row opens the combatant's statblock in a floating card, with **its own use checkboxes** (two goblins with the same statblock spend their own uses). Player characters and creatures with a *Proper name* share their HP and uses with their note instead (see [Player characters](#player-characters)). Per-round uses are cleared when the combatant's turn starts, with a notice.
  - **Notices**: applying a condition the creature is immune to, or damaging a creature with damage resistances, immunities or vulnerabilities, shows a notice (nothing is calculated: damage has no type).
  - *Change statblock* in the row menu swaps it mid-combat (a monster's second phase, a wild shape); a window asks what to do with its HP, spell slots, uses and conditions.
  - **Turn statblock**: a button in the header shows the statblock of whoever has the turn in a floating card that follows the turns. With the tracker in its own window, it sits in a panel next to it, with a draggable divider. A pin keeps any statblock open apart.
- **Turns**:
  - Next/previous turn and a round counter.
  - Defeated enemies (*Dead*) are skipped automatically; PCs and allies are never skipped. A setting removes them from the combat when you go to the next turn, and the header's menu does it at any time.
- **Hit points**:
  - **Quick field**: type `+5` to heal, `5` or `-5` to deal damage (no sign means damage), `T5` or `5T` for temporary HP or `T0` to remove them, and press Enter. A setting adds the heal (green **+**), damage (red **−**) and temporary HP (blue **T**) buttons after the field. Damage is taken from temporary HP first.
  - Temporary HP doesn't stack: a new value replaces the old one and you get a notice.
  - HP can go below 0. HP is shown as `30(18)/45` (current (temporary) / maximum).
- **Conditions**:
  - **Built-in conditions** from the SRD 5.2, plus *Bloodied*, *Concentration* and *Dead*. Each has an icon. Hover shows the name, click opens its card (with a button to remove it or lower its level), right-click removes it.
  - **Chained and cumulative**: conditions that apply others add them automatically (e.g. *Paralyzed* → *Incapacitated*). *Exhaustion* is cumulative and shows its level.
  - **Automatic**:
    - *Bloodied* is applied from HP (half or less).
    - *Dead* is applied to enemies at 0 HP, to PCs/allies at negative maximum HP, and to anyone at *Exhaustion* level 6.
    - PCs/allies at 0 HP become *Unconscious*; when healed above 0 they stay *Prone*.
    - *Concentration* reminds you of the Constitution save DC when damaged, and ends when the creature is incapacitated or drops to 0 HP.
  - **Mass conditions**: the test tubes button next to **+** applies a condition to several combatants at once: pick the condition, set its duration, caster, save or spell once, tick who gets it (or use *All*, *Enemies*, *PCs/allies*). It is applied when you click outside, in one undo step; Escape discards it. Whoever already has it gets the new details (*Exhaustion* goes up one level).
  - **Editing**: built-in and custom conditions share the same editor: name, Markdown description, icon, color, applied conditions, levels and automations (apply at HP thresholds or at another condition's level, leave another condition when ending, end with other conditions or at 0 HP, save on damage, defeat the enemy, notify). Built-in conditions can be reset or hidden.
  - **Duration, caster and saves**, all in the condition's card; changes are applied when you click outside the card (one undo step) and Escape discards them: a duration (end or start of the target's or caster's next turn, a number of rounds, or while the caster keeps *Concentration*, with an optional spell and maximum rounds; the spell field suggests your concentration spells and shows the spell as a link to its note), with quick buttons for *1 round*, *1 minute* and *Concentration* (a rounds duration carries over as the concentration's maximum); who caused it (the combatant whose turn it is is preselected); and a saving throw repeated at the end or start of each of the target's turns, with *Success: remove* / *Failure* buttons on its notice. When the last target of a concentration spell succeeds, the caster loses *Concentration*. Only *Next turn* advances durations. Players don't see any of this.
- **Saved encounters** (the encounters button; right-click it to save or load one):
  - Save the current combat as an encounter, or make one from scratch, to prepare fights or to keep a combat's state. Each encounter is a JSON file in the plugin's `encounters/` folder. A new encounter from the combat leaves out PCs and allies unless you tick *Include the combat's PCs and allies* (remembered for the next one).
  - The **Encounters window** floats inside Obsidian (drag it, resize it, keep using the tracker): a list of encounters (load, duplicate, delete) and an editor with a table of combatants where everything can be changed, with undo/redo and a *Save* button. It asks before leaving or loading with unsaved changes.
  - **Notes and maps**: link notes and maps to an encounter, or to the current combat from the header's menu. They show at the bottom of the tracker and work like Obsidian's own links; right-click one to send it to the players or remove it from the combat. Players only see the ones you send them.
  - Columns: portrait, statblock, name, initiative, quantity (*Goblin* × 4 loads Goblin 1–4), HP, max HP, temporary HP, AC, conditions, used resources, PC/ally and hidden. HP, initiative, conditions and used resources have a checkbox: unchecked columns are kept but not loaded by default. Encounters don't store portraits: they use the remembered ones. Click a header to sort; drag its edge to resize (widths are remembered, with a reset in the settings).
  - Empty HP means the statblock's average; an initiative of `+3` is a modifier rolled when loading; empty means the statblock's modifier.
  - **Group identical ones** turns Goblin 1–4 into Goblin × 4. The settings choose what is ignored when comparing (initiative and unchecked columns by default).
  - **Load** shows the same table: add to the combat or replace it, pick rows and columns, skip combatants already in the combat (same name), restore the round and turn. Names are numbered after the ones already in the combat, and conditions keep their casters.
- **Notices**: a setting sets how long the plugin's notices stay (in seconds; 0 keeps them until clicked). The bell in the header shows the last 25 notices, in case you missed one; a setting hides it.
- **On the player screen**: one button in the tracker shows or hides the initiative; Settings → Player screen → *Format* chooses between *List* and *Cards*.
  - **List**: a corner box over the shown content, or the whole screen when nothing is shown. It flows into columns so nothing needs scrolling.
  - **Cards**: one card per combatant with name, square portrait, HP (optional) and condition icons. The current turn gets a glowing white frame. Card size, spacing and text size are configurable; cards shrink only when they don't fit the window. Long names take up to two lines, and their number is always shown.
  - Defeated enemies are struck through, and their HP and conditions are hidden from players (except *Dead*).
- **Portraits**:
  - Pick any image from your vault and frame it manually: drag to move, wheel or slider to zoom, and you can go beyond the image bounds.
  - The image search opens with the character's name already filled in (without its number).
  - Portraits are remembered **per statblock** (every combatant with that statblock shares it), **per proper name** for a combatant with a statblock and its own name ("Strahd" with a Vampire statblock; until it has one, it uses the statblock's), and **per name** without a statblock. Changing or removing a portrait also updates the combatants already in combat that use it.
  - Moving or renaming an image (or its folder) in Obsidian keeps portraits working. If an image was moved outside Obsidian, the plugin looks for an image with the same file name when the vault opens and when an encounter is loaded, and fixes the path if there is only one.
  - Without a portrait, a card shows the initial plus the number (`G1`, `G2`…).

## Maps (`.smap` files)

- **Create** a map: right-click an image → *Create map from this image*, or use the command *Create map from an image*.
- **Viewing and editing**, as in notes: maps open in viewing mode, for running the game (open notes, measure, fog, laser, pen), and nothing can be created, moved or deleted by accident. Editing mode is for preparing the map. Switch with the button in the tab header, Ctrl/Cmd+E or the command *Switch map between viewing and editing*. A map you just created opens in editing mode.
- **Tool options**: the active tool shows its options, what each click does and its buttons in a box over the map. When drawing a route or a zone, *Finish* (or Enter or Escape) ends it and *Discard* removes what you just drew.
- **Markers**:
  - Optional link to a note or heading, stored as a wikilink. In viewing mode, a click opens it in the same tab (Ctrl/Cmd+click or middle click, in another one, also in editing mode), and a missing note is created; Ctrl+hover shows a preview (with the note title when the link is to a whole note).
  - **Portal / stairs**: right-click → *Use portal / stairs* moves the camera to another point or another marker (in embedded maps, right-click jumps directly). In viewing mode and in embedded maps, a click is enough if the marker has no note. A portal's point is the center of its circle. A toolbar button (also in embedded maps) shows where every portal leads, with a dashed arrow to its destination (one double-headed arrow for two-way portals); only you see them.
  - **Automatic name** (on by default): the marker takes its name from the link's alias, heading or note (or from a portal's destination) and follows renames.
  - **Icons**: emoji, letters, Lucide icons or your own SVG files. The icon picker lists your SVGs and, as one more entry of its folder dropdown, every Lucide icon Obsidian ships. SVGs go in the plugin's `icons/` folder, subfolders included; you can filter by folder and name and recolor the icon. A new marker starts with the colors of the last one you created on that map. Importing SVGs whose names already exist asks whether to replace them, skip them or save them under a new name.
  - **Anchored to route nodes**: drop a marker on a route node (or a node on a marker) and they're anchored: they move together, and measuring treats the marker as its node. One marker per node; right-click → *Unanchor from node*. While editing, the anchor button turns automatic anchoring off.
- **Side panel**: it opens over the map and lists everything *By layer* (each layer with what it contains) or *By type* (*Markers*, *Routes* and *Zones*), with a search box that filters by name.
- **Visibility**: in the panel, each marker, route, zone and layer has an **eye** for your own view and a **screen** for the players; the toolbar's *Your view* and *Players* boxes do the same for each type. They're independent, so tidying up your editor never changes what the players see. Each icon shows whether the item can really be seen and, if not, what hides it; one click turns on everything it needs. If that would reveal more items to the players, it lists them and asks first. Everything starts hidden from players.
- **Labels**: the *with name* checkboxes in *Your view* and *Players* turn labels on and off by type. You see marker and zone names and each segment's number and route; players see marker and zone names and each route's name once. Labels aren't saved.
- **Routes**:
  - Nodes, with curve points (Alt+click while drawing) that shape a route without adding nodes.
  - Each segment can have a manual distance (for maps not drawn to scale) and a manual travel time, or estimate them from a calibrated scale. Decimal fields accept a comma or a point.
  - Optional linked note with an automatic name, like markers: in viewing mode, clicking the route opens it; Ctrl+hover previews it.
- **Zones**: straight-sided polygons drawn vertex by vertex (rooms, districts, provinces…).
  - A name, which can be automatic, a linked note (click to open, Ctrl+hover to preview), fill and border colors, an area (typed, or calculated from the map scale), a layer and player visibility. The fill transparency is one setting for every zone.
  - While drawing or dragging, vertices snap to route nodes and to other zones' vertices, so neighbouring zones share their borders. Vertices that share a point move together, also when you drag a route node over them. The anchor button turns snapping and moving together off.
  - In editing mode, every zone's vertices can be dragged; select a zone to add vertices from the middle of its sides. Overlapping zones show a menu to choose which one you meant.
- **Fog of war** (turn it on in the map properties, or just pick the fog brush):
  - The whole map starts covered. A brush reveals or covers it; its size is in image pixels, so it covers the same area at any zoom, and it is set with a logarithmic slider (fine control for small brushes) or a number field, with its size in map units next to them. *Reveal all* and *Cover all* do the whole map. Every stroke can be undone.
  - **Zones**: a zone's *Fog* checkbox keeps the whole zone covered and protected from the brush; unticked, the brush decides. A brush click on a zone toggles it. Turning the fog on ticks every zone.
  - You see it semi-transparent and can hide it with the cloud button (also in embedded maps); the players see it opaque, and markers, nodes and labels under it are hidden from them unless a setting shows them.
- **Straight lines**: hold Shift while dragging markers, nodes, curve points or zone vertices, or while placing the next point of a route, a zone, a measurement or a scale calibration, to keep it at 0°, 45° or 90° from the previous position. Snapping to nodes and vertices still wins.
- **Measure**: the options of the measuring tool show the path between two nodes along visible routes, with travel time at slow (2 mph, 9 h/day), normal (3 mph, 8 h/day) or fast (4 mph, 7.5 h/day) pace (speeds shown in km/h on metric maps). When the **shortest** and the **fastest** path differ (manual segment times count first), both are listed and you can highlight either on the map. With a calibrated scale you can also measure a straight line.
- **Laser, pen and eraser** (in viewing mode): the laser is a dot that follows your cursor, and dragging draws strokes that fade; the pen draws strokes that stay until Obsidian closes (with its own color); the eraser removes pen strokes. Players see all of it. With these tools, right-drag moves the map. Color, fade time and thickness are settings.
- **Units**: each map has its own unit (kilometers, miles, meters or feet), chosen in the options of the toolbar's scale tool, which also calibrates the map, or in the map properties. Changing it converts the scale and the distances and areas you typed, so real sizes stay the same (a 5 ft grid becomes 1.52 m). Calibrating with another unit (`5 ft` on a map in meters) converts the value to the map's unit. A setting picks the unit for new maps.
- **Zoom step**: a setting for how much each mouse wheel step zooms, in the editor and in embedded maps.
- **Undo / redo** in the map editor, with the buttons in the tab header or Ctrl/Cmd+Z and Ctrl+Y (Cmd+Shift+Z on Mac). In viewing mode, undo stops at the moment you switched to it.
- **Embedding**:
  - `![[map.smap]]` shows an interactive map in a note.
  - `![[map.smap|300]]` sets the height and `![[map.smap|800x300]]` sets the width and height.
  - `![[map.smap#Marker name]]` centers the map on that marker.
  - The embed has zoom buttons and a toolbar with layers (also types and names, each with its own toggle), all labels at once, portal arrows, a button to hide the fog, fit, a **lock** (the view doesn't move at all, portals included, and the wheel scrolls the note) and a button to open the map. A setting locks every embedded map and hides the lock.
  - Zones and routes with a note open it on click and preview it on Ctrl+hover; routes show their name on hover.
- **Renaming**: renaming or moving a linked note or a map image updates the maps automatically.

### Maps on the player screen

- Send a map from the editor's toolbar (screen-with-arrow button) or right-click a `.smap` → *Send to players*.
- The players see the map full-screen, behind the initiative, with only the markers, routes, zones and layers marked as visible to them, under the fog of war. They can't move it: you choose what they see.
- **Frame**: while the map is on the player screen, a dashed frame in your editor shows what that button would send (it follows the shape of the players' window), and a solid rectangle shows what they see now. Press the button again to fly their view to your frame.
- **Live** (cast button): the players follow your view as you move. Opening side panels or resizing Obsidian never changes what they see.
- **Whole map**: the *Fit the whole map on the player screen* button shows the players the whole map without moving your view (in live view, your view moves so the frame holds the whole map).
- The fog always covers the whole map for the players, also while their view flies to a new place.
- What the players can't see is shown semi-transparent in your editor (the transparency is a setting).

## Statblocks (D&D 5e)

A statblock is a note: the creature's data lives in the note's properties, and a `strakes-statblock` code block draws it with a **template**. The built-in *D&D 2024* template follows the 2024 books (name, type, AC and initiative, HP and PB, speed, an ability table with modifiers and saves, then skills… languages, challenge, and the trait and action sections); *D&D 2014*, *Tarjeta* (a card) and *Hoja de personaje 2024* (a 2024 character sheet for player characters) are built in too. Statblocks use your theme's fonts and colors unless a template changes them, in one to four columns (fewer when there isn't room).

- **Create**: the ribbon icon (scroll) or the command *Create statblock*, or right-click a folder → *New statblock*. Notes go to a folder you choose (`Statblocks` by default), named with a prefix and a suffix (`ST-Goblin` by default). Existing notes are never overwritten. Statblock notes open in reading view with their properties collapsed, also when you come back from the form.
- **Edit** in a form: the pencil under the statblock or the command *Edit statblock*. The form replaces the note in its tab (Escape goes back) and shows a live preview: click any part of it to jump to its field, and the preview can follow the field you're in. Changes are saved as you type, with undo and redo; opening another note from the form reuses its tab. *Form in another window* moves the form to its own window, still connected to the preview, which keeps the whole tab. Tags (languages, gear, spells…) can be dragged to change their order. The icon at the end of the *Settings* row opens the template editor with that statblock in its preview. Proficiency bonus, modifiers, saves, skills, tools, initiative, passive Perception, average HP, XP and spell save DC and attack are calculated; type a value to override one. Saving throws, skills and initiative also take bonuses and permanent advantage or disadvantage. Distances can be typed in feet, meters or 5-foot squares (a setting); the note always keeps feet.
- **The form follows the template**: fields the statblock's template doesn't show go to a collapsed *Not shown by this template* section at the end, so the form only shows what you'll see (a setting shows every field in place). Alignment is picked with two selectors (or typed), abilities are laid out like the template's table, skills can be listed by ability or alphabetically, and there are fields for tools, armor and weapon proficiencies, gear and the non-magical damage resistances.
- **Traits and actions** are one list, in the order you want: each entry picks the section it goes in (traits, actions, bonus actions, reactions, legendary or lair actions) or none, so a template can place it anywhere. Entries and spellcasting blocks can be collapsible, starting closed or open. An entry can also have several named uses, each with its own checkboxes, and highlighted data (a label and a value). The introduction of the legendary or lair actions, with their uses, is an entry of type *Introduction*.
- **Attacks and saving throws**: in the form, each trait or action can be *Text*, *Attack* or *Saving throw* (or an *Introduction*, see above). Attacks take their kind, ability, reach or range, targets and damage (several parts joined by "plus", options joined by "or", each with its own text after it), and can end in a saving throw; saving throws take their ability (or two, such as Strength or Dexterity), DC, a text before the sentence, who they affect (with an area such as a cone or a line), and what happens on a failure and on a success. The statblock writes the sentence in the 2024 style ("Attack Roll: +4") or, with a template option, the 2014 one ("Weapon Attack: +4 to hit"), in the statblock's language, with the attack bonus, the DC and the damage averages calculated and the bonus, damage, DC and area highlighted. The entry's text goes after the sentence. In an attack, the name suggests your weapons (see [Weapons and armor](#weapons-and-armor)): picking one fills in the attack's kind, ability (the higher of Strength and Dexterity for finesse weapons), reach and range, damage (and two-handed damage for versatile weapons) and proficiency, and turns the attack's name into a link to the weapon's card. *Create attacks for the weapons*, in the gear, adds an attack for each weapon that doesn't have one.
- **Wrapping the selection**: in the text fields that take formatting, typing `*`, `_`, `=`, `~`, `-`, `[`, `{`, a quote or a similar sign with text selected puts it around the text instead of replacing it.
- **Highlights**: `==text==` in any text of a statblock or spell is drawn with the template's highlight style, like the bonus and damage of attacks. In the forms, the highlighter button next to each text box highlights the selected text, or removes its highlight. `--text--` dims it, with a button too.
- **Copy** a statblock to a new note with the copy button under it.
- **Use checkboxes** for uses per day or per rest (and extra uses in the creature's lair), recharges, per-day spell lists, spell slots and legendary action uses. Each row of uses says when it recovers, with one or several conditions (per day, on a short or long rest, one use on a short rest, on a die roll, each round); without any, it doesn't recover. Uses can be shown as boxes or as a counter. Ticked boxes are written as plain text inside the note's code block, not in its properties, so they survive restarts. A button under the statblock clears them all. Moving or removing an entry in the form keeps its ticked boxes with it.
- **Import** creatures from JSON bestiary files (files with a `monster` list): the command *Import statblocks* or the button in the settings. Pick the creatures from a searchable list; the ones that already have a note are listed apart so you can confirm them. Uses, recharges, spellcasting, legendary and lair actions are converted; regional effects go into the note's body. Attacks and saving throws written in the usual way (2024 and 2014, in English or translated to Spanish) become attack and saving throw fields; anything else stays as text. Creatures that the file defines as a copy of another one are left out, and the import says how many.
- **Spell lists** in the form suggest your spell notes with their level; in the drawn statblock, each spell is a link to its card (see [Spells](#spells-dd-5e)).
- **Templates** (the command *Open template editor*, or Settings → Forms and templates, which also sets the default statblock and spell templates; spell templates are edited there too): a template is a list of blocks (name, type line, properties, ability table (also as cards in a row), all saving throws or all skills in a table with proficiency marks, abilities with their skills in boxes like the 2024 character sheet, skills, a spell table, a weapon table, sections, single entries, fixed text, lines, groups, rows, grids that take any block in each cell and can stack when narrow, and collapsible blocks; the column widths of grids and of the spell and weapon tables are set by dragging a bar) that you add, drag, nest and configure, with a live preview of any statblock note. The *General* tab sets columns, distances (in feet, meters or 5-foot squares, with the others in parentheses if you want), long labels and whether melee attacks show a 5-foot reach; *Entries* sets how uses, recovery, recharges, origins, highlighted data and class options look; *Appearance* sets fonts, sizes, weights, colors, damage colors (one per damage type, chosen in Settings → Forms and templates), the frame and the checkboxes; options you haven't changed show the value you see ("16 px (default)"), sizes relative to the note text also show their pixels, and with *Appearance* open, clicking a part of the preview opens the group that styles it. Built-in templates can't be edited: duplicate one to make your own. Templates can be exported and imported as JSON, and changes can be undone. The options can also be moved to their own window. One template is the default; each statblock can pick another in its form. Renaming a template updates the notes that use it.
- **Bestiary base**: a button in the settings creates an Obsidian base with a table of every statblock note (name, CR, type, size, alignment, habitat, source), sorted by CR. Player characters have their own.
- **Embedding**: `![[ST-Goblin]]` shows the statblock in another note, such as your session notes, with working checkboxes.

### Player characters

A player character is a statblock note with *Player character* ticked: the same form, templates and checkboxes, plus what a character needs.

- **Create**: the command *Create player character*, or tick *Player character* when creating a statblock. Notes go to their own folder with their own prefix (`Statblocks/PC` and `PC-` by default). A *Player character base* button in the settings creates an Obsidian base with all of them.
- **In the form**: species and background; classes, each with its level, subclass and hit die (the total level and the proficiency bonus are calculated); experience; attuned items, with a warning above the *Attunement limit* setting; and, in each entry, its origin (class, subclass, species, background or feat).
- **Sheet**: the built-in *Hoja de personaje 2024* template is a full character sheet. *D&D 2024* and *D&D 2014* also show a character's class, species, background, Hit Dice, death saving throws, Heroic Inspiration and attunement, which creatures don't show. Your own templates can use all of it, and sections that gather the entries of one origin.
- **Prepared spells**: mark each spell as unprepared (○), prepared (●) or always prepared (★), and write how many cantrips and prepared spells the character can have. On the note's sheet, click the ○ or ● in front of a spell to prepare or unprepare it. Unprepared spells can be shown with the others, apart or not at all. When shown apart, their title keeps count of what is prepared and stays in view while you scroll the list.
- **Class options**: maneuvers, invocations, wild shapes… are a list inside an entry, with a maximum; choose them with their ○ on the sheet. The template decides whether unchosen ones are shown, and whether options are expanded, collapsed, names only (with a card on Ctrl/Cmd+hover or click), a list or cards.
- **Spell table**: the character's spells by level, with the casting time, range, saving throw or attack, and effect of each spell note. **Weapon table**: attack bonus, damage, notes and mastery of each weapon attack, the unarmed strike and the cantrips with an attack roll. In both tables, the damage of cantrips goes up with the character's level. Both can be sorted alphabetically, and the spell table can mark required materials and show targets and what happens on a successful save.
- **Unarmored Defense** and weapon masteries are supported in creatures too.
- **In the tracker**: add the character like any statblock. Its HP (current, temporary and maximum) and its uses are the ones in its note, so a change in either place shows in the other, and they stay in the note when the combat ends; the button under the sheet resets them. Initiative is left empty for the player's roll, unless a setting makes the tracker roll it. The same goes for creatures with a *Proper name* ("Strahd"), except the initiative. If you add a second copy, the note follows the first and the other keeps its own HP and uses.

## Spells (D&D 5e)

A spell is a note, like a statblock: the spell's data lives in the note's properties, and a `strakes-spell` code block draws it with a **spell template**. Built in: *D&D 2024* and *D&D 2014* (as in the books), *Compacta* (a compact block) and *Tarjeta* (a card). Templates are made and changed in the same template editor as statblocks, with spell fields such as the level line, casting time, components, materials, duration, description and "At higher levels".

- **Create**: the ribbon icon (wand) or the command *Create spell*. Notes go to a folder you choose (`Spells` by default), named with a prefix and a suffix (`SP-Fireball` by default), and open in reading view with their properties collapsed, like statblocks. Settings → Spells also creates the spell base; the default spell template is in Settings → Forms and templates.
- **Edit** in a form: the *Edit* button under the spell, the command *Edit spell* or the same option in a spell note's menu. Like the statblock form: live preview (click a part to jump to its field), saved as you type, with undo and redo, a button that opens the template editor, and fields the template doesn't show are set apart. Level, school and ritual; one or two casting times with a trigger; range, area (feet or miles) and targets (how many, who, whether they must be willing, and how many more at higher levels); components and materials, each marked as required when a spellcasting focus can't replace it; duration with concentration; description and higher levels in Markdown (left empty, the higher levels text is written from the damage that increases); casting triggers and short effects take inline formatting, and magical origins take links to notes; and the attack, saving throws (and what happens on a success), damage and healing in tables, with several parts, alternatives, damage types to choose from, repeats (the darts of *Magic Missile*), temporary HP and maximum HP (with what goes up per slot level, every few slot levels, at character levels, such as 5, 11 and 17 for cantrips, or on another condition, or with the dice that replace the previous ones from a character level on, like *Shillelagh*), conditions, origin and source.
- **Import** spells from JSON files with a `spell` list: the command *Import spells* or the button in the settings, with the same dialog as statblocks. Casting time, range and area, components, duration, description, higher levels, targets, attack, saves, damage, healing and conditions are converted, from files in English or translated to Spanish. A spell whose name already has a note from another book gets the book after its name.
- **Links**: `{@spell Fireball}` finds the spell note by its note name (without the prefix and suffix) or its `name` property; with two of the same name, the 2024 one, unless the link names a book (`{@spell Fireball||PHB}`). See [Links](#links-to-conditions-creatures-spells-weapons-and-armor).
- **Spell base**: a button in the settings or the command *Create spell base* creates an Obsidian base with a table of every spell note (name, level, school, ritual, concentration, casting time, range, duration, required material, save, attack, damage, healing, conditions, origin, book), sorted by level and name.
- **Embedding**: `![[SP-Fireball]]` shows the spell in another note.

## Weapons and armor

The plugin includes the 38 weapons and 13 armors of the SRD 5.2, with their weapon properties and masteries and their rules text.

- **Settings → Weapons and armor**: weapons, armor, masteries and properties, each with its built-in ones and your own. Click a built-in one to change it (*Reset* brings back the original) or hide it; add your own with their own name and data. Changed built-ins show a dot; hidden ones are dimmed.
- **Cards**: `{@weapon Longsword}` and `{@armor Chain Mail}` are links with a card, like conditions. A weapon card shows its category, damage, properties (with range, ammunition and two-handed damage) and mastery; properties and masteries are links to their own cards, which list the weapons that have them. An armor card shows its category, AC, minimum Strength and Stealth disadvantage. Distances follow the default template's units.
- **In statblocks**: the *Gear* field suggests weapons and armor and stores them as links; typing one's exact name (with or without a quantity, like "Javelin (6)") does the same. With the AC empty, the AC is calculated from the armor in the gear (the armor's AC plus Dexterity up to its limit, plus a shield), shown greyed out in the form and also used by the initiative tracker; with the armor note empty, the armor is listed there as links. Anything typed by hand wins. Weapon proficiencies are shown as links, and the attack name's weapon suggestions include your own weapons.
- **Import**: weapons and armor in a creature's gear, and the armor behind its AC, become links.

## Links to conditions, creatures, spells, weapons and armor

Write `{@condition Grappled}`, `{@creature Goblin}`, `{@spell Fireball}`, `{@weapon Longsword}` or `{@armor Chain Mail}` in any note. In reading view and Live Preview they become links:

- **Conditions**: Ctrl/Cmd+hover shows the condition's card; clicking pins it.
- Cards can be dragged by their header (a setting pins them when moved), and statblock cards can be resized from their bottom edge (the height is remembered) and switched between one and two columns. Floating cards always fit inside the window: on a short screen they move up or shrink so their bottom edge stays reachable.
- **Creatures**: Ctrl/Cmd+hover shows the creature's statblock, with working checkboxes; clicking opens its note, like Obsidian's own links (Ctrl/Cmd+click or middle click, in another tab; right-click, the link menu). A creature is found by its note name (without the prefix and suffix) or its `name` property.
- **Weapons and armor**: Ctrl/Cmd+hover shows the card; clicking pins it (see [Weapons and armor](#weapons-and-armor)). Names work in English or Spanish, and weapons also in plural.
- **Cards inside cards**: a link opened from an unpinned card opens a second card next to it without closing the first (a condition from a creature's statblock, a property from a weapon). Both close when the mouse leaves them; pinning the second one keeps it open, and Escape closes the last one opened.
- **Spells**: in italics; Ctrl/Cmd+hover shows the spell drawn with its template; clicking opens its note, like creatures. In a statblock's spell lists, each spell saved as a link works the same way.
- `{@condition Prone|knocked down}` shows other text, as in `[[note|alias]]`. An optional third part names the book, to pick between creatures or spells with the same name: `{@creature Aboleth||MM}` goes to the Aboleth note whose `source` property is MM. Links that aren't found use your theme's color for unresolved links; clicking one creates it: a spell or creature, its note, and opens the form; a condition, weapon or armor, its dialog with the name filled in. On the player screen, links do nothing. Nothing is converted inside code.
- **Right-click** selected text in the editor (source mode or Live Preview) or in a statblock form text box → *Link as* → *Spell*, *Creature*, *Condition*, *Weapon* or *Armor*. The statblock form also has a link button next to each text box.
- **Suggestions**: typing `{@` in a note, or in a statblock or spell form text box, suggests the kinds (spell, creature, condition, weapon, armor), then the names of that kind, searched in English and Spanish: your spell notes with their level, creature notes, conditions, weapons and armor (built-in and your own). In the statblock form, it also suggests `{@Name}` and `{@name}`, drawn as the creature's *Name in the text* ("The lich", "the lich"). Picking one completes the tag and puts the cursor after the `}`; typing `}` or pressing Enter right before a tag's `}` steps over it. Conditions, weapons and armor are written with their English name (they're shown translated with *Translate content*); creatures and spells with their note name, and the book when two notes share a name.
- **Not created yet**: after the existing names come the spells, creatures and conditions already used in some link that doesn't lead anywhere, marked *Not created* and drawn like a broken link, so you can keep writing the same name before making its note. A statblock's spell lists suggest them too.
- **Complete tags when typing `{`** (Settings → Links, off by default): `{` adds `@}` and leaves the cursor after the `@`, except in code, properties and math.
- **Colors** (Settings → Links): each kind of link (condition, creature, spell, weapon, armor, weapon mastery and property) has its own color and its own color for broken links, side by side; each defaults to your theme's and has a button to go back to it. *Color of each condition* gives condition links the color each condition has in the tracker, in statblocks and spells or everywhere. They apply in every window, the player screen included.
- **Renaming** a creature or spell note updates the links that used its old name in every note, in the text and in properties, keeping their own text and book, and shows how many changed. Links that find the note by its `name` property don't need to change and are left as they are.
- **Broken Link Repair**: with the Broken Link Repair plugin also installed, broken spell, creature and condition links are listed in its *Broken links* view and can be repaired from there. Each plugin works without the other.

## Translations

The interface text lives in one file per language, in [`src/i18n/locales/`](src/i18n/locales). Adding a language doesn't require touching the code:

1. Copy `en.json` to `<code>.json`, where `<code>` is Obsidian's language code in lowercase (`fr`, `de`, `pt-br`…). A file without a region code (`pt`) is used for every region.
2. Translate the values. Keep the keys and anything between `{{` and `}}` exactly as they are: those are filled in by the plugin.
3. Plurals: keys ending in `_one` and `_other` are the singular and plural forms of the same text. If your language needs more forms, add them with the [Unicode plural categories](https://cldr.unicode.org/index/cldr-spec/plural-rules) (`_zero`, `_two`, `_few`, `_many`).
4. Register the file in [`src/i18n/index.ts`](src/i18n/index.ts): import it and add it to `LOCALES`.
5. Run `npm test`. It checks that your file only uses existing keys and keeps the same `{{…}}` values.

Anything you leave out is shown in English, so a partial translation works. The setting *Translate content* (on the main settings page) decides whether content, that is statblocks, spells, the SRD condition texts and the weapon and armor cards, follows the interface language or stays in English. The `srd.*` keys are the condition texts from the SRD 5.2: a translation of them is a derivative of that material and keeps its CC-BY-4.0 license (see [Attribution](#attribution)). Spanish also has an alternative wording (*Dificultad*, *Puntos de vida*, *Armadura*, *Hechizo* instead of CD, PG, CA and *conjuro*), switched with the command *Toggle alternative Spanish*; it's the sparse file `es-alt.json`, which only holds the texts that change. A few words the plugin recognizes when you type them (unit names like `km` or `miles`, durations) are matched in English and Spanish only; they're in `src/map/mapData.ts` if you want to add yours.

## Data and files

- **Maps** are plain JSON files with the `.smap` extension, stored in your vault.
- **Statblocks** are Markdown notes: the creature in the note's properties and a `strakes-statblock` code block that draws it. Ticked use checkboxes are lines like `entries.1: 2` inside that code block, and so are the current HP of player characters and creatures with a *Proper name*.
- **Updating from 1.9.3 or earlier**: the first time version 1.10 opens a vault, it converts the statblock notes that need it, once, and shows how many changed: how uses recover (`recovery`) and the introductions of legendary and lair actions, now entries. Only the notes' properties and their ticked boxes change. Back up your vault first, and update the plugin on all your devices: earlier versions don't understand the converted notes. Statblock notes from 1.9.3 or earlier added to the vault later aren't converted.
- **Spells** are Markdown notes too: the spell in the note's properties and a `strakes-spell` code block that draws it.
- **Updating to 1.11**: nothing is converted. Create the spell base again to get its new columns (the old one is left as it is), and import your spells again, or edit them in the form, to fill in the new fields. Saving a spell in the form replaces the cost and *consumed* of its materials with *Required*.
- **Updating to 1.12**: nothing is converted. Create the spell base again to see damage and healing with their modifiers and repeats (the old one is left as it is), and import again, or edit in the form, the spells whose dice change with the character's level, such as *Shillelagh*. Maps now open in viewing mode, and the commands have new names but keep the hotkeys you gave them.
- **Settings, the current combat, custom conditions, custom weapons and armor, statblock and spell templates and remembered portraits** are stored in the plugin's `data.json`. Each combatant keeps its own ticked statblock checkboxes there, except the ones that use their note's. If that file can't be read, the plugin keeps a copy of it (`data-damaged-<date>.json`) and starts with the default settings. If it changes while Obsidian is open, for example through Sync, it is read again.
- **Saved encounters** are JSON files in `<vault>/.obsidian/plugins/strakes-ttrpg/encounters/`. Like the icons folder, plugin updates don't touch it, but uninstalling the plugin deletes it.
- **Not saved**: labels, laser and pen drawings, the live view, undo history and the notice history only last while Obsidian is open.
- **Custom SVG icons** live in `<vault>/.obsidian/plugins/strakes-ttrpg/icons/`. Plugin updates don't touch this folder, but uninstalling the plugin deletes it.
- **SVG sanitizing**: every SVG is cleaned before it is displayed. Scripts, event handlers, HTML elements, link-changing animations, `javascript:` links and external resources (including those referenced from CSS) are removed.

## Notes for reviewers

- **Map embeds** use `app.embedRegistry.registerExtension` so that `![[file.smap]]` renders an interactive map. This is the same internal mechanism Obsidian uses for Canvas and Bases embeds; there is no public API for custom embeds yet. Registration is guarded: if the API is missing or changes, the plugin keeps working and only map embeds are unavailable.
- **The player screen** is a regular view opened with `workspace.openPopoutLeaf()`, and so are the windows for a form or the template editor's options.
- **Undo and redo keys**: no default hotkeys are registered. Ctrl/Cmd+Z and Ctrl+Y (Cmd+Shift+Z on Mac) are handled only while one of the plugin's own views or windows is in use, and in a text field they undo the typing. Ctrl/Cmd+E switches a map between viewing and editing only while the map is in use. `document.execCommand` is used only to undo or redo in a text field from the commands, and to insert text while keeping the field's own undo history: there is no other API for either.
- **Collapsed properties on statblock and spell notes** use the internal `app.foldManager` (there is no public API to fold a note's properties), and, when one of these notes is opened, the view's internal `metadataEditor.setCollapse()` (what Obsidian itself calls when switching modes). Both are guarded: if they are missing, the properties stay expanded.
- **Links in Live Preview** are a CodeMirror 6 view plugin registered with `registerEditorExtension`.
- **Link suggestions** in the editor are an `EditorSuggest`; completing `{` and stepping over `}` are a CodeMirror 6 input handler and keymap registered with `registerEditorExtension`. In form text boxes (an `EditorSuggest` can't attach to a `<textarea>`), the plugin draws its own popup with Obsidian's `suggestion-container` classes.
- **Updating links on rename** changes other notes only after a creature or spell note is renamed, with `vault.process` for the text and `fileManager.processFrontMatter` for properties, and shows a notice with the count.
- **Converting statblock notes** happens once per vault, the first time 1.10 or later starts, with `fileManager.processFrontMatter` for properties and `vault.process` for the code block, only in statblock notes that need it, and shows a notice with the count.
- **Broken Link Repair support** talks to that plugin only through custom workspace events (`broken-link-repair:ready`, `broken-link-repair:request-api`), with no internal APIs; it is unregistered when the plugin unloads.
- **"Link as" submenu** in the editor's context menu uses the internal `MenuItem.setSubmenu()` (the public API has no submenus; Obsidian uses it for its own menus). It is guarded: if it is missing, the options are added as plain items.
- **The statblock form tab** calls the internal `leaf.updateHeader()` to refresh its title when its note is renamed. It is guarded: if it is missing, the title updates the next time the tab is opened.
- **Closing the settings** when the Encounters window or the template editor is opened from them uses the internal `app.setting.close()`. It is guarded: if it is missing, the settings stay open behind the window.
- **Network and telemetry**: none.

## Attribution

This work includes material from the System Reference Document 5.2 ("SRD 5.2") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

The Spanish translations of the SRD 5.2 condition texts, weapon and armor names, and weapon property and mastery texts are a derivative of that material and are shared under the same license.

Bundled library: [Leaflet](https://leafletjs.com/) (BSD 2-Clause License).

## License

The plugin's code is released under the [MIT License](LICENSE). SRD 5.2 material is licensed under CC-BY-4.0, as stated above.

## Development

```bash
npm install
npm run dev     # rebuild on save
npm run build   # type-check + production build
npm test        # run the tests in tests/
```

Source code is in `src/`. The build outputs `main.js` and `styles.css`, which Obsidian loads together with `manifest.json`.
