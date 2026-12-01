/**
 * Step 8.2 — PF2e Remastered measured area templates.
 *
 * Contract covered here:
 *   - burst/cone grid intersections use the 5-10-5 cell distance;
 *   - emanation measures from the source footprint edge (1x1 and Large 2x2);
 *   - line templates are 5 ft wide and respect their direction;
 *   - solid walls and closed doors block Line of Effect, open doors pass;
 *   - token search matches full and partial footprint overlap.
 *
 * Runs in Node (`tests/run-node.js`).
 */
(function (root, factory) {
  "use strict";

  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../src/Core/Rules/measured-templates.js"),
    );
  } else {
    root.PF2e = root.PF2e || {};
    root.PF2e.TestSuites = root.PF2e.TestSuites || [];
    root.PF2e.TestSuites.push({
      name: "Core/Rules — Measured Templates",
      register: factory(root.PF2EMeasuredTemplates),
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (
  MeasuredTemplates,
) {
  "use strict";

  if (!MeasuredTemplates) {
    throw new Error("Measured templates tests require the core module.");
  }

  const { computeTemplateCells, findTokensInTemplate, getTokenFootprint } =
    MeasuredTemplates;

  function countCells(params) {
    return computeTemplateCells(params).length;
  }

  function keys(cells) {
    return cells.map(function (cell) {
      return cell.gridX + ":" + cell.gridY;
    });
  }

  function hasCell(cells, gridX, gridY) {
    return keys(cells).indexOf(gridX + ":" + gridY) !== -1;
  }

  function wall(type, x1, y1, x2, y2, extra) {
    return Object.assign(
      { type: type, x1: x1, y1: y1, x2: x2, y2: y2, open: false },
      extra || {},
    );
  }

  return function register(harness) {
    const test = harness.test;
    const assertEqual = harness.assertEqual;
    const assertDeepEqual = harness.assertDeepEqual;
    const assertTrue = harness.assertTrue;

    // ------------------------------------------------------------- footprint

    test("token footprints honour size keys and explicit widthSquares", function () {
      assertDeepEqual(getTokenFootprint({ size: "med", gridX: 3, gridY: 4 }), {
        x: 3,
        y: 4,
        w: 1,
        h: 1,
      });
      assertDeepEqual(getTokenFootprint({ size: "large", gridX: 3, gridY: 4 }), {
        x: 3,
        y: 4,
        w: 2,
        h: 2,
      });
      assertDeepEqual(
        getTokenFootprint({ widthSquares: 3, x: 250, y: 150 }, 100),
        { x: 2, y: 1, w: 3, h: 3 },
      );
    });

    // ---------------------------------------------------------------- burst

    test("burst 5 ft covers a 2x2 block around the grid intersection", function () {
      const cells = computeTemplateCells({
        shape: "burst",
        originX: 10,
        originY: 10,
        distanceFeet: 5,
      });
      assertEqual(cells.length, 4);
      assertTrue(hasCell(cells, 9, 9));
      assertTrue(hasCell(cells, 9, 10));
      assertTrue(hasCell(cells, 10, 9));
      assertTrue(hasCell(cells, 10, 10));
    });

    test("burst 10 ft uses the 5-10-5 distance (12 cells, corners excluded)", function () {
      const cells = computeTemplateCells({
        shape: "burst",
        originX: 10,
        originY: 10,
        distanceFeet: 10,
      });
      assertEqual(cells.length, 12);
      // Straight 10 ft is included; the 15-ft diagonal corner is not.
      assertTrue(hasCell(cells, 11, 9));
      assertTrue(!hasCell(cells, 12, 8));
    });

    test("burst 20 ft produces the canonical 44-cell PF2e footprint", function () {
      const cells = computeTemplateCells({
        shape: "burst",
        originX: 10,
        originY: 10,
        distanceFeet: 20,
      });
      assertEqual(cells.length, 44);
      assertTrue(hasCell(cells, 10, 6));
      assertTrue(hasCell(cells, 6, 10));
    });

    // ----------------------------------------------------------------- cone

    test("cone 15 ft orthogonal footprint is stable on the grid", function () {
      const cells = computeTemplateCells({
        shape: "cone",
        originX: 10,
        originY: 10,
        distanceFeet: 15,
        directionDeg: 0,
      });
      // The supplied 90-degree discretisation yields 8 orthogonal cells.
      assertEqual(cells.length, 8);
      assertTrue(hasCell(cells, 10, 9));
      assertTrue(hasCell(cells, 10, 10));
      assertTrue(hasCell(cells, 12, 9));
      assertTrue(hasCell(cells, 12, 10));
    });

    test("cone 15 ft diagonal footprint is stable on the grid", function () {
      const cells = computeTemplateCells({
        shape: "cone",
        originX: 10,
        originY: 10,
        distanceFeet: 15,
        directionDeg: 45,
      });
      // Diagonal tracing of the same 90-degree cone covers 6 cells.
      assertEqual(cells.length, 6);
      assertTrue(hasCell(cells, 10, 10));
      assertTrue(hasCell(cells, 12, 10));
      assertTrue(hasCell(cells, 10, 12));
    });

    // ------------------------------------------------------------ emanation

    test("emanation around a 1x1 token excludes or includes the source cells", function () {
      const withoutSelf = computeTemplateCells({
        shape: "emanation",
        sourceBox: { x: 10, y: 10, w: 1, h: 1 },
        distanceFeet: 15,
        includesSelf: false,
      });
      const withSelf = computeTemplateCells({
        shape: "emanation",
        sourceBox: { x: 10, y: 10, w: 1, h: 1 },
        distanceFeet: 15,
        includesSelf: true,
      });
      assertEqual(withoutSelf.length, 36);
      assertEqual(withSelf.length, 37);
      assertTrue(!hasCell(withoutSelf, 10, 10));
      assertTrue(hasCell(withSelf, 10, 10));
    });

    test("emanation around a Large 2x2 token measures from the footprint edge", function () {
      const withoutSelf = computeTemplateCells({
        shape: "emanation",
        sourceBox: { x: 10, y: 10, w: 2, h: 2 },
        distanceFeet: 15,
        includesSelf: false,
      });
      const withSelf = computeTemplateCells({
        shape: "emanation",
        sourceBox: { x: 10, y: 10, w: 2, h: 2 },
        distanceFeet: 15,
        includesSelf: true,
      });
      assertEqual(withoutSelf.length, 48);
      assertEqual(withSelf.length, 52);
      assertTrue(!hasCell(withoutSelf, 10, 10));
      assertTrue(!hasCell(withoutSelf, 11, 11));
      assertTrue(hasCell(withSelf, 10, 10));
      assertTrue(hasCell(withSelf, 11, 11));
    });

    // ----------------------------------------------------------------- line

    test("line 30 ft is one cell wide when started from a cell centre", function () {
      const cells = computeTemplateCells({
        shape: "line",
        originX: 10.5,
        originY: 10.5,
        distanceFeet: 30,
        directionDeg: 0,
      });
      assertEqual(cells.length, 7);
      assertDeepEqual(keys(cells), [
        "10:10",
        "11:10",
        "12:10",
        "13:10",
        "14:10",
        "15:10",
        "16:10",
      ]);
    });

    test("line 30 ft diagonal follows the 45-degree direction", function () {
      const cells = computeTemplateCells({
        shape: "line",
        originX: 10.5,
        originY: 10.5,
        distanceFeet: 30,
        directionDeg: 45,
      });
      assertEqual(cells.length, 13);
      assertTrue(hasCell(cells, 10, 10));
      assertTrue(hasCell(cells, 14, 14));
      // The line never leaves the diagonal band.
      for (const cell of cells) {
        assertTrue(
          Math.abs(cell.gridX - cell.gridY) <= 1,
          "diagonal line cell " + cell.gridX + ":" + cell.gridY + " drifted",
        );
      }
    });

    // ---------------------------------------------------------- line of effect

    test("a solid wall blocks line of effect beyond it (block-any)", function () {
      const withoutWall = computeTemplateCells({
        shape: "line",
        originX: 10.5,
        originY: 10.5,
        distanceFeet: 30,
        directionDeg: 0,
        gridSize: 100,
      });
      const withWall = computeTemplateCells({
        shape: "line",
        originX: 10.5,
        originY: 10.5,
        distanceFeet: 30,
        directionDeg: 0,
        gridSize: 100,
        walls: [wall("normal", 1200, 1000, 1200, 1100)],
      });
      assertEqual(withoutWall.length, 7);
      assertEqual(withWall.length, 2);
      assertDeepEqual(keys(withWall), ["10:10", "11:10"]);
    });

    test("closed doors block, open doors and ethereal walls let the effect pass", function () {
      const base = {
        shape: "line",
        originX: 10.5,
        originY: 10.5,
        distanceFeet: 30,
        directionDeg: 0,
        gridSize: 100,
      };
      const closedDoor = computeTemplateCells(
        Object.assign({}, base, {
          walls: [wall("door", 1200, 1000, 1200, 1100, { open: false })],
        }),
      );
      const openDoor = computeTemplateCells(
        Object.assign({}, base, {
          walls: [wall("door", 1200, 1000, 1200, 1100, { open: true })],
        }),
      );
      const ethereal = computeTemplateCells(
        Object.assign({}, base, {
          walls: [wall("ethereal", 1200, 1000, 1200, 1100)],
        }),
      );
      assertEqual(closedDoor.length, 2);
      assertEqual(openDoor.length, 7);
      assertEqual(ethereal.length, 7);
    });

    test("burst cells are filtered individually by walls", function () {
      const cells = computeTemplateCells({
        shape: "burst",
        originX: 10,
        originY: 10,
        distanceFeet: 10,
        gridSize: 100,
        walls: [wall("normal", 1100, 800, 1100, 1300)],
      });
      assertEqual(cells.length, 10);
      assertTrue(!hasCell(cells, 11, 9));
      assertTrue(!hasCell(cells, 11, 10));
    });

    // ------------------------------------------------------------ auto-target

    test("findTokensInTemplate matches full and partial Large footprints", function () {
      const cells = computeTemplateCells({
        shape: "burst",
        originX: 10,
        originY: 10,
        distanceFeet: 10,
      });
      const tokens = [
        { id: "small-hit", gridX: 9, gridY: 9, widthSquares: 1 },
        { id: "large-partial", gridX: 11, gridY: 8, widthSquares: 2 },
        { id: "far", gridX: 30, gridY: 30, widthSquares: 1 },
        { id: "actor-size", size: "lg", gridX: 9, gridY: 11 },
      ];
      const matched = findTokensInTemplate({
        cells: cells,
        tokens: tokens,
        gridSize: 100,
      });
      assertDeepEqual(
        matched.map(function (token) {
          return token.id;
        }),
        ["small-hit", "large-partial", "actor-size"],
      );
    });

    test("findTokensInTemplate returns no targets for an empty template", function () {
      assertDeepEqual(
        findTokensInTemplate({
          cells: [],
          tokens: [{ id: "token-1", gridX: 0, gridY: 0 }],
        }),
        [],
      );
    });
  };
});
