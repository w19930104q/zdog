/* eslint-env node */
/**
 * Fixed multi-layer scene for Canvas/SVG parity checks.
 *
 * The scene is built deterministically and rendered from one Zdog graph.
 * It covers the cases called out by the product export:
 *  - a stroke-only hollow Cylinder with different front/rear colors
 *  - two overlapping z-stacked faces with different paint order
 *  - two orientation cases for backface culling
 *  - public round line caps and rounded rectangle corners
 */

var Zdog = require('../js/index.js');

var TAU = Zdog.TAU;

var VIEW = {
  width: 380,
  height: 280,
  zoom: 2,
};

function buildScene() {
  var root = new Zdog.Anchor({
    // A fixed oblique product pose. The rotations are part of the scene,
    // not frame-dependent animation, so both backends see identical values.
    rotate: { x: -TAU/9, y: TAU/10 },
  });
  var items = {};

  function label( item, name ) {
    item.testLabel = name;
    items[ name ] = item;
    return item;
  }

  var cylinder = label( new Zdog.Cylinder({
    addTo: root,
    diameter: 72,
    length: 34,
    translate: { x: -78, y: -8, z: 0 },
    stroke: 6,
    fill: false,
    color: '#E62',
    backface: '#C25',
    frontFace: '#EA0',
  }), 'hollowCylinder' );

  label( cylinder.group, 'cylinderSurfaceGroup' );
  label( cylinder.frontBase, 'cylinderFrontBase' );
  label( cylinder.rearBase, 'cylinderRearBase' );

  label( new Zdog.Ellipse({
    addTo: root,
    diameter: 70,
    translate: { x: 82, y: -24, z: -14 },
    stroke: 6,
    fill: true,
    color: '#2563EB',
    backface: true,
  }), 'stackedRearFace' );

  label( new Zdog.Ellipse({
    addTo: root,
    diameter: 70,
    translate: { x: 82, y: -24, z: 14 },
    stroke: 6,
    fill: true,
    color: '#F59E0B',
    backface: true,
  }), 'stackedFrontFace' );

  label( new Zdog.Ellipse({
    addTo: root,
    diameter: 46,
    translate: { x: 56, y: 86, z: 0 },
    stroke: 4,
    fill: true,
    color: '#16A34A',
    backface: false,
  }), 'backfaceVisibleFace' );

  label( new Zdog.Ellipse({
    addTo: root,
    diameter: 46,
    translate: { x: 118, y: 86, z: 0 },
    rotate: { y: TAU/2 },
    stroke: 4,
    fill: true,
    color: '#DC2626',
    backface: false,
  }), 'backfaceCulledFace' );

  label( new Zdog.RoundedRect({
    addTo: root,
    width: 54,
    height: 36,
    cornerRadius: 10,
    translate: { x: -112, y: 86, z: 0 },
    stroke: 4,
    fill: true,
    color: '#0891B2',
  }), 'roundedRectangle' );

  label( new Zdog.Shape({
    addTo: root,
    path: [
      { x: -150, y: 122 },
      { x: -108, y: 108 },
      { x: -66, y: 130 },
      { x: -24, y: 116 },
    ],
    stroke: 12,
    color: '#7C3AED',
    closed: false,
  }), 'roundEndpointLine' );

  return {
    root: root,
    items: items,
    view: VIEW,
  };
}

module.exports = {
  VIEW: VIEW,
  buildScene: buildScene,
};
