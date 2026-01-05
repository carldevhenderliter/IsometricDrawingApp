const svg = document.getElementById("canvas");
const gridGroup = document.getElementById("grid");
const drawLayer = document.getElementById("draw-layer");
const undoButton = document.getElementById("undo");
const redoButton = document.getElementById("redo");
const toolButtons = Array.from(document.querySelectorAll("[data-tool]"));

const GRID_STEP = 40;
const RAD_30 = Math.PI / 6;
const SQRT3 = Math.sqrt(3);
const COS30 = SQRT3 / 2;
const SIN30 = 0.5;
let activeTool = "line";
let drawing = null;
let undoStack = [];
let redoStack = [];
let activeInput = null;

const isoDirections = [
  { angle: 0 },
  { angle: 30 },
  { angle: 90 },
  { angle: 150 },
].flatMap(({ angle }) => {
  const radians = (angle * Math.PI) / 180;
  const x = Math.cos(radians);
  const y = Math.sin(radians);
  return [
    { x, y },
    { x: -x, y: -y },
  ];
});

function setActiveTool(tool) {
  activeTool = tool;
  toolButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.tool === tool);
  });
}

function updateUndoRedo() {
  undoButton.disabled = undoStack.length === 0;
  redoButton.disabled = redoStack.length === 0;
}

function getClientPoint(source) {
  let x = source.clientX;
  let y = source.clientY;
  if (!Number.isFinite(x) && Number.isFinite(source.pageX)) {
    x = source.pageX - window.scrollX;
  }
  if (!Number.isFinite(y) && Number.isFinite(source.pageY)) {
    y = source.pageY - window.scrollY;
  }
  if (!Number.isFinite(x) && Number.isFinite(source.x)) {
    x = source.x;
  }
  if (!Number.isFinite(y) && Number.isFinite(source.y)) {
    y = source.y;
  }
  return { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0 };
}

function svgPointFromEvent(event) {
  const source = event.touches?.[0] || event.changedTouches?.[0] || event;
  const { x: clientX, y: clientY } = getClientPoint(source);
  const rect = svg.getBoundingClientRect();
  return {
    x: clientX - rect.left,
    y: clientY - rect.top,
  };
}

function isInvalidStart(point, event) {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    return true;
  }
  if (event.pointerType === "mouse") {
    return false;
  }
  const source = event.touches?.[0] || event.changedTouches?.[0] || event;
  const { x: clientX, y: clientY } = getClientPoint(source);
  return clientX === 0 && clientY === 0;
}

function snapToIsoGrid(point) {
  const m = Math.round((-SIN30 * point.x + COS30 * point.y) / GRID_STEP);
  const n = Math.round((-SIN30 * point.x - COS30 * point.y) / GRID_STEP);
  return {
    x: -(m + n) * GRID_STEP,
    y: ((m - n) * GRID_STEP) / SQRT3,
  };
}

function snapDirection(start, current) {
  const dx = current.x - start.x;
  const dy = current.y - start.y;
  let best = isoDirections[0];
  let bestDot = dx * best.x + dy * best.y;
  isoDirections.forEach((dir) => {
    const dot = dx * dir.x + dy * dir.y;
    if (Math.abs(dot) > Math.abs(bestDot)) {
      bestDot = dot;
      best = dir;
    }
  });
  const snappedLength = bestDot;
  return {
    x: start.x + best.x * snappedLength,
    y: start.y + best.y * snappedLength,
  };
}

function createStrokeGroup() {
  const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
  drawLayer.appendChild(group);
  return group;
}

function createLine(start, end, parent = drawLayer) {
  const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
  line.setAttribute("x1", start.x);
  line.setAttribute("y1", start.y);
  line.setAttribute("x2", end.x);
  line.setAttribute("y2", end.y);
  parent.appendChild(line);
  return line;
}

function updateLine(line, start, end) {
  line.setAttribute("x1", start.x);
  line.setAttribute("y1", start.y);
  line.setAttribute("x2", end.x);
  line.setAttribute("y2", end.y);
}

function createPath(start, parent = drawLayer) {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", `M ${start.x} ${start.y}`);
  parent.appendChild(path);
  return path;
}

function extendPath(path, point) {
  const d = path.getAttribute("d") || "";
  path.setAttribute("d", `${d} L ${point.x} ${point.y}`);
}

function commitElement(element) {
  undoStack.push(element);
  redoStack = [];
  updateUndoRedo();
}

function undo() {
  const element = undoStack.pop();
  if (!element) return;
  element.remove();
  redoStack.push(element);
  updateUndoRedo();
}

function redo() {
  const element = redoStack.pop();
  if (!element) return;
  drawLayer.appendChild(element);
  undoStack.push(element);
  updateUndoRedo();
}

function getBoxIntersections(perp, offset, width, height) {
  const points = [];
  if (Math.abs(perp.y) > 1e-6) {
    const yAtX0 = (offset - perp.x * 0) / perp.y;
    if (yAtX0 >= 0 && yAtX0 <= height) points.push({ x: 0, y: yAtX0 });

    const yAtX1 = (offset - perp.x * width) / perp.y;
    if (yAtX1 >= 0 && yAtX1 <= height) points.push({ x: width, y: yAtX1 });
  }

  if (Math.abs(perp.x) > 1e-6) {
    const xAtY0 = (offset - perp.y * 0) / perp.x;
    if (xAtY0 >= 0 && xAtY0 <= width) points.push({ x: xAtY0, y: 0 });

    const xAtY1 = (offset - perp.y * height) / perp.x;
    if (xAtY1 >= 0 && xAtY1 <= width) points.push({ x: xAtY1, y: height });
  }

  if (points.length < 2) return null;
  return [points[0], points[points.length - 1]];
}

function drawGrid() {
  gridGroup.innerHTML = "";
  const width = svg.clientWidth;
  const height = svg.clientHeight;

  const directions = [
    { dir: { x: 0, y: 1 }, step: GRID_STEP, alignToZero: true },
    { dir: { x: Math.cos(RAD_30), y: Math.sin(RAD_30) }, step: GRID_STEP, alignToZero: true },
    { dir: { x: Math.cos(Math.PI - RAD_30), y: Math.sin(Math.PI - RAD_30) }, step: GRID_STEP, alignToZero: true },
  ];

  directions.forEach(({ dir, step, alignToZero }) => {
    const perp = { x: -dir.y, y: dir.x };
    const corners = [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: 0, y: height },
      { x: width, y: height },
    ];
    const offsets = corners.map((p) => perp.x * p.x + perp.y * p.y);
    const min = Math.min(...offsets) - step * 2;
    const max = Math.max(...offsets) + step * 2;
    const start = alignToZero ? Math.floor(min / step) * step : min;
    for (let offset = start; offset <= max; offset += step) {
      const intersection = getBoxIntersections(perp, offset, width, height);
      if (!intersection) continue;
      const [p1, p2] = intersection;
      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      line.setAttribute("x1", p1.x);
      line.setAttribute("y1", p1.y);
      line.setAttribute("x2", p2.x);
      line.setAttribute("y2", p2.y);
      gridGroup.appendChild(line);
    }
  });
}

function handlePointerDown(event) {
  event.preventDefault();
  if (event.pointerType === "touch") {
    return;
  }
  const inputType = event.pointerType || "mouse";
  if (activeInput && activeInput !== inputType) {
    return;
  }
  activeInput = inputType;
  const start = svgPointFromEvent(event);
  const group = createStrokeGroup();
  if (activeTool === "free") {
    const path = createPath(start, group);
    drawing = { type: "free", group, path, last: start, moved: false };
  } else {
    const startPoint = isInvalidStart(start, event) ? null : start;
    const line = createLine(startPoint || { x: 0, y: 0 }, startPoint || { x: 0, y: 0 }, group);
    const snap = activeTool === "line";
    drawing = { type: "line", group, line, start: startPoint, snap };
  }
  svg.setPointerCapture(event.pointerId);
}

function handlePointerMove(event) {
  if (event.pointerType === "touch") {
    return;
  }
  const inputType = event.pointerType || "mouse";
  if (activeInput && activeInput !== inputType) {
    return;
  }
  if (!drawing) return;
  const current = svgPointFromEvent(event);
  if (drawing.type === "free") {
    const dx = current.x - drawing.last.x;
    const dy = current.y - drawing.last.y;
    if (Math.hypot(dx, dy) < 0.5) {
      return;
    }
    extendPath(drawing.path, current);
    drawing.last = current;
    drawing.moved = true;
    return;
  }
  if (!drawing.start) {
    drawing.start = current;
    updateLine(drawing.line, drawing.start, drawing.start);
  }
  const endPoint = drawing.snap ? snapDirection(drawing.start, current) : current;
  updateLine(drawing.line, drawing.start, endPoint);
}

function handlePointerUp(event) {
  if (event.pointerType === "touch") {
    return;
  }
  const inputType = event.pointerType || "mouse";
  if (activeInput && activeInput !== inputType) {
    return;
  }
  if (!drawing) return;
  svg.releasePointerCapture(event.pointerId);
  const { group } = drawing;
  if (drawing.type === "free") {
    if (!drawing.moved) {
      group.remove();
    } else {
      commitElement(group);
    }
  } else {
    const { line, start } = drawing;
    if (!start) {
      group.remove();
      drawing = null;
      activeInput = null;
      return;
    }
    const end = {
      x: parseFloat(line.getAttribute("x2")),
      y: parseFloat(line.getAttribute("y2")),
    };
    if (Math.hypot(end.x - start.x, end.y - start.y) < 1) {
      group.remove();
    } else {
      commitElement(group);
    }
  }
  drawing = null;
  activeInput = null;
}

function svgPointFromTouchEvent(event) {
  const touch = event.touches[0] || event.changedTouches[0];
  return touch ? svgPointFromEvent(touch) : svgPointFromEvent(event);
}

function handleTouchStart(event) {
  if (activeInput && activeInput !== "touch") {
    return;
  }
  activeInput = "touch";
  event.preventDefault();
  const start = svgPointFromTouchEvent(event);
  const group = createStrokeGroup();
  if (activeTool === "free") {
    const path = createPath(start, group);
    drawing = { type: "free", group, path, last: start, moved: false };
  } else {
    const startPoint = isInvalidStart(start, event) ? null : start;
    const line = createLine(startPoint || { x: 0, y: 0 }, startPoint || { x: 0, y: 0 }, group);
    const snap = activeTool === "line";
    drawing = { type: "line", group, line, start: startPoint, snap };
  }
}

function handleTouchMove(event) {
  if (activeInput && activeInput !== "touch") {
    return;
  }
  if (!drawing) return;
  event.preventDefault();
  const current = svgPointFromTouchEvent(event);
  if (drawing.type === "free") {
    const dx = current.x - drawing.last.x;
    const dy = current.y - drawing.last.y;
    if (Math.hypot(dx, dy) < 0.5) {
      return;
    }
    extendPath(drawing.path, current);
    drawing.last = current;
    drawing.moved = true;
    return;
  }
  if (!drawing.start) {
    drawing.start = current;
    updateLine(drawing.line, drawing.start, drawing.start);
  }
  const endPoint = drawing.snap ? snapDirection(drawing.start, current) : current;
  updateLine(drawing.line, drawing.start, endPoint);
}

function handleTouchEnd(event) {
  if (activeInput && activeInput !== "touch") {
    return;
  }
  if (!drawing) {
    return;
  }
  event.preventDefault();
  const { group } = drawing;
  if (drawing.type === "free") {
    if (!drawing.moved) {
      group.remove();
    } else {
      commitElement(group);
    }
  } else {
    const { line, start } = drawing;
    if (!start) {
      group.remove();
      drawing = null;
      activeInput = null;
      return;
    }
    const end = {
      x: parseFloat(line.getAttribute("x2")),
      y: parseFloat(line.getAttribute("y2")),
    };
    if (Math.hypot(end.x - start.x, end.y - start.y) < 1) {
      group.remove();
    } else {
      commitElement(group);
    }
  }
  drawing = null;
  activeInput = null;
}

window.addEventListener("resize", drawGrid);
svg.addEventListener("pointerdown", handlePointerDown);
svg.addEventListener("pointermove", handlePointerMove);
svg.addEventListener("pointerup", handlePointerUp);
svg.addEventListener("pointercancel", handlePointerUp);
svg.addEventListener("touchstart", handleTouchStart, { passive: false });
svg.addEventListener("touchmove", handleTouchMove, { passive: false });
svg.addEventListener("touchend", handleTouchEnd, { passive: false });
svg.addEventListener("touchcancel", handleTouchEnd, { passive: false });

undoButton.addEventListener("click", undo);
redoButton.addEventListener("click", redo);

toolButtons.forEach((button) => {
  button.addEventListener("click", () => setActiveTool(button.dataset.tool));
});

setActiveTool("line");
updateUndoRedo();
drawGrid();
