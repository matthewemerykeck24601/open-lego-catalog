/** Mesh or picture → voxels → bricks → downloadable files. */

import { colorsForPalette, quantizeGrid } from "./color.js";
import { meshColorVariance } from "./mesh.js";
import { voxelizeMesh, hollowGrid, paintFromImage, smoothGrid, countOcc, reliefFromImage } from "./voxelize.js";
import { buildModel } from "./brickify.js";
import { exportModel } from "./export.js";

function detailSettings(detail) {
  if (detail === "solid") return { hollowAt: Infinity, thickness: 1, smooth: 0, basePlates: 0 };
  if (detail === "more") return { hollowAt: 9000, thickness: 2, smooth: 1, basePlates: 2 };
  return { hollowAt: 6000, thickness: 1, smooth: 1, basePlates: 2 };
}

export function buildSet({ mesh, grid, catalog, options, imagePixels, meta }) {
  const palette = colorsForPalette(catalog, options.palette);
  const detail = detailSettings(options.detail);
  let voxels = grid || null;
  if (!voxels) {
    if (mesh) {
      voxels = voxelizeMesh(mesh, options);
      const procedural = mesh.gridUnits === "studs";
      const uncolored = meshColorVariance(mesh) < 8;
      if (!procedural && imagePixels && uncolored) voxels = paintFromImage(voxels, imagePixels);
      if (!procedural && detail.smooth) voxels = smoothGrid(voxels, detail.smooth);
      if (!procedural && countOcc(voxels) > detail.hollowAt) {
        voxels = hollowGrid(voxels, detail.thickness, detail.basePlates);
      }
    } else if (imagePixels) {
      voxels = reliefFromImage(imagePixels, options);
    } else {
      throw new Error("Nothing to build");
    }
  }
  const color = quantizeGrid(voxels.occ, voxels.rgb, palette);
  const model = buildModel(color, voxels.nx, voxels.ny, voxels.nz, catalog, options.partsMode);
  const files = exportModel(model.parts, catalog, {
    filename: meta.filename,
    title: meta.title,
    referenceSet: options.referenceSet,
    source: meta.source,
  });
  const kidLines = kidSummary(files.groups);
  return {
    parts: model.parts,
    groups: files.groups,
    files,
    kidLines,
    report: {
      pieces: model.parts.length,
      studsX: voxels.nx,
      studsZ: voxels.nz,
      plates: voxels.ny,
      supports: model.supports,
      floating: model.floatingAfter.length,
      palette: options.palette,
      partsMode: options.partsMode,
      detail: options.detail,
      referenceSet: options.referenceSet || "",
      source: meta.source,
    },
  };
}

function kidSummary(groups) {
  return [...groups]
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 6)
    .map((g) => `${g.qty} × ${g.color} ${g.name}`);
}
