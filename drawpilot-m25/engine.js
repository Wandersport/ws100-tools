(() => {
  "use strict";

  const SVG = "http://www.w3.org/2000/svg";
  const WIDTH = 1920;
  const HEIGHT = 1080;
  const WIPE_SECONDS = 0.45;
  const HAND_SCALE = 0.55;
  const HAND_TIP = { x: 12, y: 18 };
  const SVG_NUMBER = "[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?";
  const MOVE_POINT = new RegExp(`^\\s*(${SVG_NUMBER})[\\s,]*(${SVG_NUMBER})`, "i");
  const options = new URLSearchParams(location.search);
  const handEnabled = options.get("hand") !== "0";
  const board = document.getElementById("board");
  const paper = document.getElementById("paper");
  const sceneLayer = document.getElementById("scene-layer");
  const pen = document.getElementById("pen");
  const bootstrap = window.__DRAW_PILOT_BOOTSTRAP__;
  document.documentElement.toggleAttribute("data-export", Boolean(bootstrap?.exportMode));
  const speedWords = [["70", "seventy"], ["60", "sixty"], ["50", "fifty"], ["40", "forty"]];
  const beatAliases = new Map([
    ["117 miles", ["one hundred and seventeen miles", "one hundred seventeen miles"]],
    ["£100", ["100 pounds", "one hundred pounds", "a hundred pounds", "100 fixed penalty",
      "one hundred fixed penalty", "a hundred fixed penalty"]],
    ["three points", ["3 points"]],
  ]);

  const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(value, maximum));
  const mix = (start, end, amount) => start + (end - start) * amount;
  const ease = (amount) => amount * amount * (3 - 2 * amount);
  const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  const visible = (node, show) => node.style.setProperty("visibility", show ? "visible" : "hidden");

  function svg(tag, attributes = {}) {
    const element = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    return element;
  }

  function makePaper() {
    let seed = 351539;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const fiberPaths = ["", "", ""];
    for (let index = 0; index < 1600; index += 1) {
      const x = (random() * 307).toFixed(1);
      const y = (random() * 251).toFixed(1);
      const dx = (random() * 2.2 + 0.2).toFixed(1);
      const dy = (random() * 1.5 - 0.75).toFixed(1);
      fiberPaths[index % fiberPaths.length] += `M${x} ${y}l${dx} ${dy}`;
    }
    for (const [index, color] of ["#8b7a56", "#aa9980", "#ffffff"].entries()) {
      paper.append(svg("path", {
        d: fiberPaths[index], fill: "none", stroke: color, "stroke-width": index === 2 ? 0.85 : 0.7,
        opacity: index === 2 ? 0.36 : 0.135, "stroke-linecap": "round",
      }));
    }
  }

  function words(value) {
    return (String(value).normalize("NFKC").toLowerCase()
      .match(/(?:£\s*)?[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+|(?<=\p{N})[,.]\p{N}+)*/gu) || [])
      .map((word) => word.replace(/\s/g, "").replace(/’/g, "'"));
  }

  function cueTokens(scene) {
    return (scene.cues || []).flatMap((cue) => {
      const tokens = words(cue.text);
      const start = clamp(Number(cue.start), scene.start, scene.end);
      const end = clamp(Number(cue.end), start, scene.end);
      if (!Number.isFinite(start) || !Number.isFinite(end)) return [];
      return tokens.map(word => ({ word, start, end }));
    });
  }

  function findPhrase(tokens, phrase) {
    const wanted = words(phrase);
    if (!wanted.length) return null;
    const index = tokens.findIndex((_, offset) =>
      wanted.every((word, position) => word === tokens[offset + position]?.word));
    return index < 0 ? null : {
      start: tokens[index].start,
      end: tokens[index + wanted.length - 1].end,
      index,
    };
  }

  function speedChanges(tokens) {
    const seventy = tokens.findIndex(({ word }, index) => speedWords[0].includes(word)
      && (tokens[index + 1]?.word === "mph" || tokens[index + 1]?.word === "miles"
        || tokens.slice(Math.max(0, index - 4), index).some(({ word: prior }) => prior === "limit")));
    if (seventy < 0) return [];
    const changes = [{ value: 70, time: tokens[seventy].start, cue: tokens[seventy] }];
    let offset = seventy;
    for (const [number, spelled] of speedWords.slice(1)) {
      const next = tokens.findIndex(({ word }, index) => index > offset && (word === number || word === spelled));
      if (next < 0 || next - offset > 12) break;
      changes.push({ value: Number(number), time: tokens[next].start, cue: tokens[next] });
      offset = next;
    }
    return changes;
  }

  function importDrawing(markup, prefix) {
    const xml = markup.replace(/(\sdata-unit)(?![\w-]|\s*=)(?=[\s/>])/g, '$1=""');
    const parsed = new DOMParser().parseFromString(xml, "image/svg+xml");
    if (parsed.documentElement.localName !== "svg" || parsed.querySelector("parsererror")) {
      throw new Error(`Invalid SVG for ${prefix}`);
    }
    const drawing = document.importNode(parsed.documentElement, true);
    const ids = new Map([...drawing.querySelectorAll("[id]")].map((node) => [node.id, `${prefix}-${node.id}`]));
    for (const node of drawing.querySelectorAll("*")) {
      for (const attribute of [...node.attributes]) {
        const value = attribute.value;
        if (attribute.name === "id") node.id = ids.get(value);
        else if (/^(?:xlink:)?href$/.test(attribute.name) && ids.has(value.slice(1))) {
          node.setAttributeNS(attribute.namespaceURI, attribute.name, `#${ids.get(value.slice(1))}`);
        } else if (value.includes("url(")) {
          node.setAttribute(attribute.name, value.replace(/url\(\s*(['"]?)#([^\s'")]+)\1\s*\)/g,
            (original, quote, id) => ids.has(id) ? `url(#${ids.get(id)})` : original));
        }
      }
    }
    return drawing;
  }

  function fitTitle(title) {
    const limit = WIDTH - 184;
    const originalSize = Number(title.getAttribute("font-size"));
    const width = title.getComputedTextLength();
    if (width > limit) title.setAttribute("font-size", Math.max(1, originalSize * limit / width));
  }

  function clockInScene(scene, time) {
    return clamp(time, scene.start, scene.end);
  }

  function setStyle(node, name, saved) {
    if (saved.value) node.style.setProperty(name, saved.value, saved.priority);
    else node.style.removeProperty(name);
  }

  function savedStyle(node, name) {
    return { value: node.style.getPropertyValue(name), priority: node.style.getPropertyPriority(name) };
  }

  function dashMask(path, length, computed, id) {
    if (computed.strokeDasharray === "none") return null;
    const bounds = path.getBBox();
    const padding = Math.max(20, parseFloat(computed.strokeWidth) * 4);
    const mask = svg("mask", {
      id, maskUnits: "userSpaceOnUse", maskContentUnits: "userSpaceOnUse",
      x: bounds.x - padding, y: bounds.y - padding,
      width: bounds.width + 2 * padding, height: bounds.height + 2 * padding,
    });
    const trace = path.cloneNode(false);
    for (const name of ["id", "class", "style", "transform", "pathLength", "visibility", "mask"]) {
      trace.removeAttribute(name);
    }
    Object.entries({
      fill: "none", stroke: "#fff", "stroke-opacity": 1, opacity: 1,
      "stroke-width": Math.max(2, parseFloat(computed.strokeWidth) + 1),
      "stroke-linecap": "butt", "stroke-dasharray": `${length} ${length}`,
    }).forEach(([name, value]) => trace.style.setProperty(name, value, "important"));
    mask.append(trace);
    board.querySelector("defs").append(mask);
    return { id, trace, original: savedStyle(path, "mask") };
  }

  function preparePath(node, toBoard, id) {
    const length = node.getTotalLength();
    if (!(length > 0)) return null;
    const matrix = toBoard.multiply(node.getCTM());
    const point = (at) => node.getPointAtLength(at).matrixTransform(matrix);
    const computed = getComputedStyle(node);
    const nominalLength = Number(node.getAttribute("pathLength")) || length;
    const mask = dashMask(node, length, computed, id);
    return {
      node, length, nominalLength, point, mask, from: point(0), to: point(length),
      weight: Math.max(10, Math.pow(length, 0.72)),
      dasharray: savedStyle(node, "stroke-dasharray"), dashoffset: savedStyle(node, "stroke-dashoffset"),
      linecap: savedStyle(node, "stroke-linecap"), fill: savedStyle(node, "fill"), state: undefined,
    };
  }

  function splitSubpaths(node) {
    if (node.localName !== "path") return [node];
    const pieces = node.getAttribute("d")?.match(/[Mm][^Mm]*/g) || [];
    if (pieces.length < 2) return [node];
    const segments = [];
    const originalLength = node.getTotalLength();
    const originalNominalLength = Number(node.getAttribute("pathLength"));
    let endpoint = { x: 0, y: 0 };
    for (const piece of pieces) {
      const position = piece.slice(1).match(MOVE_POINT);
      if (!position) return [node];
      const relative = piece[0] === "m";
      const x = Number(position[1]) + (relative ? endpoint.x : 0);
      const y = Number(position[2]) + (relative ? endpoint.y : 0);
      const tail = piece.slice(1 + position[0].length).trimStart().replace(/^,\s*/, "");
      const implicitLine = /^[.\d+-]/.test(tail) ? (relative ? "l" : "L") : "";
      const segment = node.cloneNode(false);
      segment.removeAttribute("id");
      segment.setAttribute("d", `M${x} ${y}${implicitLine}${tail}`);
      segments.push(segment);
      const length = segment.getTotalLength();
      endpoint = length > 0 ? segment.getPointAtLength(length) : { x, y };
      if (originalNominalLength && originalLength) {
        segment.setAttribute("pathLength", originalNominalLength * length / originalLength);
      }
    }
    if (getComputedStyle(node).fill === "none") {
      node.replaceWith(...segments);
    } else {
      for (const segment of segments) {
        node.before(segment);
        segment.style.setProperty("fill", "none", "important");
        segment.outlineSource = node;
      }
      node.style.visibility = "hidden";
    }
    return segments;
  }

  function prepareSpeed(drawing, tokens) {
    const labels = [...drawing.querySelectorAll("[data-speed-value]")];
    if (!labels.length) return null;
    const groups = labels.filter((node) =>
      /^\d+$/.test(node.dataset.speedValue) && (labels.length > 1 || !node.matches("text, tspan")));
    const variants = groups.map((node) => ({ node, value: Number(node.dataset.speedValue),
      display: node.style.display === "none" ? "" : node.style.display }));
    const label = labels[0];
    const node = label.matches("text, tspan") ? label : label.querySelector("text, tspan");
    if (!variants.length && !node) return null;
    return { variants, node, group: label.closest("[data-unit]"), changes: speedChanges(tokens), current: undefined };
  }

  function prepareUnits(drawing, tokens, sceneIndex, speed) {
    const toBoard = board.getCTM().inverse();
    return [...drawing.querySelectorAll("[data-unit]")].map((group, index) => {
      const belongs = (element) => element.closest("[data-unit]") === group;
      const fills = [...group.querySelectorAll(".fill")].filter(belongs);
      const paths = [...group.querySelectorAll(".outline :is(path, line, rect, circle, ellipse, polygon, polyline)")]
        .filter((node) => belongs(node) && !node.closest("defs"))
        .flatMap(splitSubpaths)
        .map((node, pathIndex) => preparePath(node, toBoard, `trace-${sceneIndex}-${index}-${pathIndex}`))
        .filter(Boolean);
      const sources = new Set(paths.map(({ node }) => node.outlineSource).filter(Boolean));
      const beat = group.closest("[data-beat]")?.getAttribute("data-beat");
      const normalizedBeat = words(beat || "").join(" ");
      const phrases = beat ? [beat, ...(beatAliases.get(normalizedBeat) || [])] : [];
      const spokenSpeed = speed?.group === group && !drawing.querySelector('[data-beat="70"]') ? speed.changes[0] : null;
      const cue = phrases.map((phrase) => findPhrase(tokens, phrase)).find(Boolean)
        || (spokenSpeed ? { ...spokenSpeed.cue, index: tokens.indexOf(spokenSpeed.cue), lead: -0.17 } : null);
      const weight = Math.max(20, paths.reduce((sum, path) => sum + path.weight, 0));
      return { group, index, fills, paths, sources, beat, cue, weight, filled: undefined };
    });
  }

  function unitBands(units) {
    const bands = [];
    let pending = [];
    for (const unit of units) {
      const previous = bands.at(-1);
      if (unit.cue && previous?.cue?.index === unit.cue.index && pending.length === 0) {
        previous.units.push(unit);
      } else if (unit.cue) {
        bands.push({ units: [...pending, unit], cue: unit.cue });
        pending = [];
      } else {
        pending.push(unit);
      }
    }
    if (pending.length) bands.push({ units: pending, cue: null });
    return bands.flatMap((band) => {
      if (!band.cue) return [band];
      const first = band.units.findIndex((unit) => unit.cue);
      const followups = band.units.slice(first + 1);
      if (!followups.length) return [band];
      const cueLength = band.cue.end - band.cue.start;
      return [
        { units: band.units.slice(0, first + 1), cue: { ...band.cue, lead: -0.06 } },
        ...followups.map((unit, index) => ({ units: [unit],
          cue: { ...band.cue, lead: (cueLength + 0.12) * (index + 1) / followups.length } })),
      ];
    });
  }

  function scheduleUnit(unit, start, end, tracks) {
    unit.start = start;
    unit.end = end;
    const weights = unit.paths.map((path, index) => {
      const next = unit.paths[index + 1];
      const jump = next && distance(path.to, next.from) > 4
        ? clamp(distance(path.to, next.from) * 0.085, 7, 32)
        : 0;
      return { draw: path.weight, jump };
    });
    const allWeight = weights.reduce((sum, { draw, jump }) => sum + draw + jump, 0);
    let cursor = start;
    for (const [index, path] of unit.paths.entries()) {
      const { draw, jump } = weights[index];
      path.start = cursor;
      path.end = index === unit.paths.length - 1 ? end : cursor + (end - start) * draw / allWeight;
      cursor = path.end + (end - start) * jump / allWeight;
      tracks.push({ unit, path });
    }
  }

  function scheduleScene(scene, units) {
    const tracks = [];
    const span = scene.end - scene.start;
    const opening = scene.start + Math.min(scene.start ? 0.66 : 0.14, span * 0.18);
    const deadline = scene.end - Math.min(0.34, span * 0.13);
    const bands = unitBands(units);
    let cursor = opening;
    for (const [index, band] of bands.entries()) {
      const countAfter = bands.length - index - 1;
      const available = deadline - cursor;
      const reserve = Math.min(0.31, available / (countAfter + 1) * 0.52) * countAfter;
      const minimumEnd = cursor + Math.min(0.26, available / (countAfter + 1) * 0.65);
      const wanted = band.cue
        ? band.cue.start + (band.cue.lead ?? -0.065)
        : index === 0 ? scene.start + span * 0.79 : deadline;
      const end = clamp(wanted, minimumEnd, deadline - reserve);
      const weight = band.units.reduce((sum, unit) => sum + unit.weight, 0);
      const preferredDuration = clamp(0.38 + weight / 242, 0.66, 5.2);
      const start = index === 0 ? cursor : Math.max(cursor, end - preferredDuration);
      let position = start;
      for (const [unitIndex, unit] of band.units.entries()) {
        const next = band.units[unitIndex + 1];
        const gap = next
          ? Math.min(0.085, (end - start) * 0.22 / band.units.length)
          : 0;
        const unitEnd = next ? position + (end - start) * unit.weight / weight : end;
        scheduleUnit(unit, position, unitEnd - gap, tracks);
        position = unitEnd;
      }
      cursor = end + Math.min(0.055, Math.max(0, deadline - end) / 3);
    }
    return tracks;
  }

  function pathAt(path, time) {
    const progress = clamp((time - path.start) / (path.end - path.start), 0, 1);
    const nextState = progress === 0 ? "waiting" : progress === 1 ? "complete" : "drawing";
    if (nextState !== path.state) {
      visible(path.node, nextState !== "waiting");
      if (nextState === "drawing") {
        if (path.mask) path.node.style.setProperty("mask", `url(#${path.mask.id})`, "important");
        else {
          path.node.style.setProperty("stroke-dasharray",
            `${path.nominalLength} ${path.nominalLength}`, "important");
          path.node.style.setProperty("stroke-linecap", "butt", "important");
        }
        path.node.style.setProperty("fill", "none", "important");
      } else {
        if (path.mask) setStyle(path.node, "mask", path.mask.original);
        else {
          setStyle(path.node, "stroke-dasharray", path.dasharray);
          setStyle(path.node, "stroke-dashoffset", path.dashoffset);
          setStyle(path.node, "stroke-linecap", path.linecap);
        }
        setStyle(path.node, "fill", path.fill);
      }
      path.state = nextState;
    }
    if (nextState === "drawing") {
      const dash = path.mask ? path.mask.trace : path.node;
      const length = path.mask ? path.length : path.nominalLength;
      dash.style.setProperty("stroke-dashoffset", length * (1 - progress), "important");
    }
    return progress;
  }

  function prepareMotion(drawing, units) {
    const route = drawing.querySelector("[data-motion-route]");
    if (!route) return [];
    const length = route.getTotalLength();
    if (!(length > 0)) return [];
    const loop = (at) => (at % length + length) % length;
    const angleAt = (at) => {
      const a = route.getPointAtLength(loop(at - 1));
      const b = route.getPointAtLength(loop(at + 1));
      return Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    };
    const spacing = length / 256;
    const samples = Array.from({ length: 256 }, (_, i) => route.getPointAtLength(i * spacing));
    return units.flatMap((unit) => {
      const anchor = unit.group.getAttribute("data-motion-anchor");
      if (!anchor) return [];
      const [x, y] = anchor.split(" ").map(Number);
      const origin = { x, y };
      let nearest = 0;
      let best = Infinity;
      for (const [i, point] of samples.entries()) {
        const error = distance(point, origin);
        if (error < best) {
          nearest = i;
          best = error;
        }
      }
      const offset = nearest * spacing;
      const baseline = route.getPointAtLength(offset);
      const angle = angleAt(offset);
      return [(time) => {
        if (time <= unit.end) {
          if (unit.group.hasAttribute("transform")) unit.group.removeAttribute("transform");
          return;
        }
        const seconds = time - unit.end;
        const at = loop(offset + 95 * seconds * Math.min(1, seconds / 0.22));
        const point = route.getPointAtLength(at);
        unit.group.setAttribute("transform", `translate(${point.x - baseline.x} ${point.y - baseline.y}) rotate(${angleAt(at) - angle} ${x} ${y})`);
      }];
    });
  }

  function prepareScene(scene, index, markup) {
    const group = svg("g", { "data-scene": scene.id });
    const drawing = importDrawing(markup, `scene-${index}`);
    const title = svg("text", { x: 100, y: 99, "font-size": 66, class: "board-title" });
    title.textContent = scene.title;
    group.append(drawing, title);
    if (scene.asset === "orbital") group.append(svg("path", {d:"M102 123Q630 130 1180 120",fill:"none",stroke:"#17689a","stroke-width":6,"stroke-linecap":"round"}));
    sceneLayer.append(group);
    fitTitle(title);
    if (scene.asset === "orbital") {
      const end = 100 + title.getComputedTextLength();
      group.lastChild.setAttribute("d", `M102 123Q${end/2} 130 ${end} 120`);
    }
    const tokens = cueTokens(scene);
    const speed = prepareSpeed(drawing, tokens);
    const units = prepareUnits(drawing, tokens, index, speed);
    const tracks = scheduleScene(scene, units);
    const motion = prepareMotion(drawing, units);
    group.style.display = "none";
    const handScale = HAND_SCALE * Number(drawing.dataset.handMultiplier || 1);
    return { ...scene, group, units, tracks, speed, motion, handScale, completeAt: units.at(-1)?.end ?? scene.start };
  }

  function positionHand(point, opacity, scale) {
    visible(pen, handEnabled && opacity > 0);
    if (!handEnabled || opacity <= 0) return null;
    const right = clamp((point.x - 1450) / 310, 0, 1);
    const bottom = clamp((point.y - 800) / 180, 0, 1);
    const angle = -6 - 31 * ease(right) - 25 * ease(bottom);
    pen.setAttribute("transform",
      `translate(${point.x} ${point.y}) rotate(${angle}) scale(${scale}) translate(${-HAND_TIP.x} ${-HAND_TIP.y})`);
    pen.setAttribute("opacity", opacity);
    return { x: point.x, y: point.y, angle, opacity };
  }

  function handDuring(tracks, time, scale) {
    const nextIndex = tracks.findIndex(({ path }) => path.start > time);
    const next = tracks[nextIndex]?.path;
    const prior = tracks[nextIndex === -1 ? tracks.length - 1 : nextIndex - 1]?.path;
    if (prior && next && next.start - prior.end <= 0.21) {
      const fraction = clamp((time - prior.end) / (next.start - prior.end), 0, 1);
      const travel = distance(prior.to, next.from);
      if (travel > 310) {
        const outgoing = fraction < 0.5;
        const point = outgoing ? prior.to : next.from;
        const amount = ease(outgoing ? 2 * fraction : 2 * (1 - fraction));
        return positionHand({ x: point.x + amount * 45, y: point.y + amount * 17 }, 1 - amount, scale);
      }
      const amount = ease(fraction);
      const lift = Math.sin(fraction * Math.PI) * Math.min(13, travel * 0.18);
      return positionHand({ x: mix(prior.to.x, next.from.x, amount),
        y: mix(prior.to.y, next.from.y, amount) - lift }, 1, scale);
    }
    if (prior && time - prior.end < 0.19) {
      const amount = ease(clamp((time - prior.end) / 0.19, 0, 1));
      return positionHand({ x: prior.to.x + amount * 95, y: prior.to.y + amount * 37 }, 1 - amount, scale);
    }
    if (next && next.start - time < 0.13) {
      const amount = ease(clamp((next.start - time) / 0.13, 0, 1));
      return positionHand({ x: next.from.x + amount * 67, y: next.from.y + amount * 23 }, 1 - amount, scale);
    }
    visible(pen, false);
    return null;
  }

  function drawScene(scene, time, showHand) {
    const current = clockInScene(scene, time);
    let active = null;
    let completedUnits = 0;
    let completedPaths = 0;
    let speed = null;
    for (const unit of scene.units) {
      const fill = current >= unit.end;
      if (fill !== unit.filled) {
        for (const element of unit.fills) visible(element, fill);
        for (const source of unit.sources) visible(source, fill);
        for (const path of unit.paths) {
          if (path.node.outlineSource) path.node.style.display = fill ? "none" : "";
        }
        unit.filled = fill;
      }
      if (fill) completedUnits += 1;
      const wash = ease(clamp((current - unit.end) / 0.13, 0, 1));
      if (wash !== unit.wash) {
        for (const element of unit.fills) element.style.opacity = wash === 1 ? "" : String(wash);
        unit.wash = wash;
      }
      for (const [index, path] of unit.paths.entries()) {
        const progress = pathAt(path, current);
        if (progress === 1) completedPaths += 1;
        if (progress > 0 && progress < 1) {
          const point = path.point(path.length * progress);
          active = { unit: unit.index, path: index, length: path.length, progress,
            x: point.x, y: point.y, beat: unit.beat ?? null };
        }
      }
    }
    if (scene.speed?.changes.length) {
      const change = scene.speed.changes.findLast(({ time: at }) => current >= at);
      speed = change?.value ?? null;
      if (scene.speed.current !== speed) {
        for (const variant of scene.speed.variants) {
          variant.node.style.display = variant.value === speed ? variant.display : "none";
        }
        if (!scene.speed.variants.length) scene.speed.node.textContent = speed ?? "";
        scene.speed.current = speed;
      }
    }
    for (const update of scene.motion) update(current);
    const hand = showHand ? active ? positionHand(active, 1, scene.handScale) : handDuring(scene.tracks, current, scene.handScale) : null;
    return { active, completedUnits, completedPaths, speed, hand };
  }

  let storyboard;
  let scenes;

  function renderAtTime(seconds) {
    if (!scenes?.length) throw new Error("DrawPilot is still loading");
    const time = clamp(Number.isFinite(Number(seconds)) ? Number(seconds) : 0, 0, storyboard.duration);
    const index = Math.max(0, scenes.findLastIndex(({ start }) => start <= time));
    const scene = scenes[index];
    const previous = scenes[index - 1];
    const elapsed = time - scene.start;
    const wipe = Boolean(previous && elapsed < WIPE_SECONDS);
    for (const candidate of scenes) {
      candidate.group.style.display = candidate === scene || (wipe && candidate === previous) ? "" : "none";
    }
    const slide = wipe ? ease(elapsed / WIPE_SECONDS) : 1;
    const settle = previous && elapsed >= WIPE_SECONDS && elapsed < 0.63
      ? -5 * Math.sin(Math.PI * (elapsed - WIPE_SECONDS) / 0.18) ** 2 : 0;
    scene.group.setAttribute("transform", `translate(${WIDTH * (1 - slide) + settle} 0)`);
    if (wipe) {
      previous.group.setAttribute("transform", `translate(${-WIDTH * slide} 0)`);
      drawScene(previous, previous.end, false);
    }
    const result = drawScene(scene, time, true);
    return { ...result, time, sceneId: scene.id, sceneIndex: index, wipe,
      totalUnits: scene.units.length, totalPaths: scene.tracks.length, completeAt: scene.completeAt };
  }

  function renderPlan() {
    return scenes.map(({ id, asset, title, start, end, completeAt, units, speed }) => ({
      id, asset, title, start, end, completeAt, speed: speed?.changes.map(({ value, time }) => ({ value, time })) || [],
      units: units.map((unit) => ({ start: unit.start, end: unit.end, beat: unit.beat ?? null,
        cue: unit.cue || null, fills: unit.fills.length, paths: unit.paths.map((path) => ({
          start: path.start, end: path.end, length: path.length,
          from: { x: path.from.x, y: path.from.y }, to: { x: path.to.x, y: path.to.y },
        })) })),
    }));
  }

  function inspectAtTime(time) {
    const result = renderAtTime(time);
    const scene = scenes[result.sceneIndex];
    let tip = null;
    if (result.hand) {
      const transformed = new DOMPoint(HAND_TIP.x, HAND_TIP.y)
        .matrixTransform(board.getCTM().inverse().multiply(pen.getCTM()));
      tip = { x: transformed.x, y: transformed.y };
    }
    const activePath = result.active && scene.units[result.active.unit].paths[result.active.path];
    let activeStroke = null;
    if (activePath) {
      const dash = activePath.mask ? activePath.mask.trace : activePath.node;
      const length = activePath.mask ? activePath.length : activePath.nominalLength;
      activeStroke = { visibility: getComputedStyle(activePath.node).visibility,
        progress: 1 - parseFloat(getComputedStyle(dash).strokeDashoffset) / length };
    }
    const speedText = scene.speed?.variants.length
      ? scene.speed.variants.filter(({ node }) => getComputedStyle(node).display !== "none")
        .map(({ value }) => value).join(",")
      : scene.speed?.node?.textContent ?? null;
    return { ...result, tip, speedText,
      activeStroke,
      units: scene.units.map(({ fills, paths, end }) => ({
        end,
        fills: fills.map((fill) => getComputedStyle(fill).visibility),
        paths: paths.map(({ node, state }) => ({ visibility: getComputedStyle(node).visibility, state })),
      })),
    };
  }

  function fetchLocal(file, type) {
    return fetch(file, { credentials: "same-origin", mode: "same-origin" }).then((response) => {
      if (!response.ok) throw new Error(`Could not load ${file} (${response.status})`);
      return response[type]();
    });
  }

  function verifyStoryboard(data) {
    if (!Number.isFinite(data?.duration) || data.duration <= 0 || !Array.isArray(data.scenes) || !data.scenes.length) {
      throw new Error("The storyboard must include a positive duration and at least one scene");
    }
    let start = -Infinity;
    let end = 0;
    for (const scene of data.scenes) {
      if (!/^[a-z0-9_-]+$/i.test(scene.asset) || typeof scene.title !== "string"
        || !Number.isFinite(scene.start) || !Number.isFinite(scene.end)
        || scene.start < start || scene.start < end - 0.001 || scene.end <= scene.start) {
        throw new Error(`Invalid storyboard scene ${scene.id}`);
      }
      start = scene.start;
      end = scene.end;
    }
  }

  function wirePreview() {
    const audio = document.getElementById("narration");
    const play = document.getElementById("play");
    const scrub = document.getElementById("scrub");
    const readout = document.getElementById("time-readout");
    const sceneMenu = document.getElementById("scene-menu");
    const status = document.getElementById("status");
    const formatTime = (seconds) =>
      `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
    const buttons = scenes.map((scene, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = scene.title;
      button.addEventListener("click", () => seek(index ? Math.min(scene.start + WIPE_SECONDS + 0.18, scene.end) : scene.start));
      sceneMenu.append(button);
      return button;
    });
    let requestedTime = 0;
    let frameId = 0;
    let sceneIndex = -1;

    function show(time) {
      const result = renderAtTime(time);
      scrub.value = result.time;
      scrub.setAttribute("aria-valuetext", formatTime(result.time));
      scrub.style.setProperty("--position", `${100 * result.time / storyboard.duration}%`);
      readout.textContent = `${formatTime(result.time)} / ${formatTime(storyboard.duration)}`;
      if (sceneIndex !== result.sceneIndex) {
        buttons[sceneIndex]?.removeAttribute("aria-current");
        buttons[result.sceneIndex].setAttribute("aria-current", "step");
        sceneIndex = result.sceneIndex;
      }
    }

    function seek(time) {
      audio.pause();
      requestedTime = clamp(time, 0, storyboard.duration);
      if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) {
        audio.currentTime = Math.min(requestedTime, audio.duration);
      }
      show(requestedTime);
    }

    function tick() {
      if (audio.paused) return;
      const time = audio.currentTime;
      if (time >= storyboard.duration) {
        seek(storyboard.duration);
        return;
      }
      requestedTime = time;
      show(time);
      frameId = requestAnimationFrame(tick);
    }

    function label(playing) {
      play.setAttribute("aria-label", playing ? "Pause narration" : "Play narration");
      play.dataset.playing = String(playing);
    }

    async function toggle() {
      if (!audio.paused) {
        audio.pause();
        return;
      }
      if (requestedTime >= Math.min(storyboard.duration, audio.duration || storyboard.duration) - 0.018) seek(0);
      try {
        await audio.play();
        status.textContent = "";
      } catch {
        status.textContent = "Narration could not play. You can still scrub through the scenes.";
      }
    }

    scrub.max = storyboard.duration;
    scrub.disabled = false;
    play.disabled = false;
    label(false);
    scrub.addEventListener("input", () => seek(Number(scrub.value)));
    play.addEventListener("click", toggle);
    audio.addEventListener("loadedmetadata", () => {
      audio.currentTime = Math.min(requestedTime, audio.duration);
    });
    audio.addEventListener("play", () => {
      label(true);
      cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(tick);
    });
    audio.addEventListener("pause", () => {
      label(false);
      cancelAnimationFrame(frameId);
    });
    audio.addEventListener("ended", () => seek(storyboard.duration));
    audio.addEventListener("error", () => {
      status.textContent = "Narration is unavailable. You can still scrub through the scenes.";
    });
    const voice = storyboard.voice;
    const voiceFile = typeof voice === "object" && voice ? voice.audio || voice.file || voice.src : voice;
    audio.src = typeof voiceFile === "string" && /^[\w./-]+\.(?:mp3|m4a|wav|ogg)$/i.test(voiceFile)
      ? voiceFile : storyboard.previewAudio || "narration.wav";
    show(0);
  }

  async function load() {
    makePaper();
    storyboard = bootstrap?.storyboard ?? await fetchLocal("storyboard.json", "json");
    verifyStoryboard(storyboard);
    const assets = [...new Set([...storyboard.scenes.map(({ asset }) => asset), "hand"])];
    const drawings = bootstrap?.assets ?? Object.fromEntries(await Promise.all(assets.map(async (asset) =>
      [asset, await fetchLocal(`library/${asset}.svg`, "text")])));
    await document.fonts.ready;
    scenes = storyboard.scenes.map((scene, index) => prepareScene(scene, index, drawings[scene.asset]));
    const hand = importDrawing(drawings.hand, "pen-drawing");
    hand.setAttribute("width", "280");
    hand.setAttribute("height", "190");
    hand.setAttribute("overflow", "visible");
    pen.append(hand);
    if (!bootstrap?.exportMode) wirePreview();
    renderAtTime(0);
    return { duration: storyboard.duration, width: WIDTH, height: HEIGHT, handEnabled };
  }

  window.renderAtTime = renderAtTime;
  const ready = load();
  window.drawPilot = { ready, plan: renderPlan, inspectAtTime };
  ready.catch((error) => {
    console.error(error);
    document.getElementById("status").textContent = error.message;
  });
})();
