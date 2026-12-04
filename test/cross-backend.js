/* eslint-env node */
/**
 * Cross-backend parity check for the fixed multi-layer scene.
 *
 * Renders the same updated Zdog graph to:
 *  1. a recording Canvas 2D context (Canvas backend output), and
 *  2. a mock SVG tree (SVG backend output).
 *
 * It compares paint order/labels, normalized edge commands, stroke state,
 * backface visibility, and per-layer/global bounding boxes. It also writes
 * test/output/cross-backend-report.json and test/output/fixed-scene.svg.
 */

var fs = require('fs');
var path = require('path');
var Zdog = require('../js/index.js');
var fixedScene = require('./fixed-scene');
var harness = require('./parity-harness');

harness.installMockDocument();

var failures = [];
var checks = 0;

function check( condition, message, details ) {
  checks += 1;
  if ( condition ) {
    console.log( '  ok - ' + message );
  } else {
    failures.push({ message: message, details: details || null });
    console.log( '  FAIL - ' + message );
    if ( details !== undefined ) {
      console.log( '         ' + JSON.stringify( details ) );
    }
  }
}

function deepEqual( a, b ) {
  return JSON.stringify( a ) === JSON.stringify( b );
}

function hasPathJoin( commands ) {
  var drawSegmentCount = 0;
  commands.forEach( function( command ) {
    if ( command[0] === 'L' || command[0] === 'C' ) {
      drawSegmentCount += 1;
    }
  } );
  return drawSegmentCount > 1 || commands.some( function( command ) {
    return command[0] === 'Z';
  } );
}

function boundsDelta( a, b ) {
  if ( !a || !b ) {
    return Infinity;
  }
  return Math.max(
      Math.abs( a.minX - b.minX ),
      Math.abs( a.minY - b.minY ),
      Math.abs( a.maxX - b.maxX ),
      Math.abs( a.maxY - b.maxY )
  );
}

console.log('Building and updating fixed multi-layer scene...');
var scene = fixedScene.buildScene();
scene.root.updateGraph();

console.log('Rendering Canvas offscreen output...');
var canvasContext = harness.createTraceContext();
canvasContext.lineCap = 'round';
canvasContext.lineJoin = 'round';
scene.root.renderGraphCanvas( canvasContext );

console.log('Rendering SVG offscreen output...');
var svgRoot = harness.createMockSvgRoot();
scene.root.renderGraphSvg( svgRoot );

harness.collectItems( scene.root, [] ).forEach( function( item ) {
  if ( item.svgElement && item.testLabel ) {
    item.svgElement.testLabel = item.testLabel;
  }
} );

var labelMatcher = harness.createLabelMatcher( scene );
var canvasRecords = harness.getCanvasRecords( canvasContext, labelMatcher );
var svgRecords = harness.getSvgRecords( svgRoot );
var canvasOrder = canvasRecords.map( function( record ) {
  return record.label;
} );
var svgOrder = svgRecords.map( function( record ) {
  return record.label;
} );

var svgByLabel = {};
var canvasByLabel = {};
svgRecords.forEach( function( record ) {
  if ( record.label ) {
    svgByLabel[ record.label ] = record;
  }
} );
canvasRecords.forEach( function( record ) {
  if ( record.label ) {
    canvasByLabel[ record.label ] = record;
  }
} );

console.log('\nLayer order:');
console.log( '  Canvas: ' + canvasOrder.join(' -> ') );
console.log( '  SVG:    ' + svgOrder.join(' -> ') );

check( deepEqual( canvasOrder, svgOrder ),
    'Canvas and SVG emit the same labeled layer order',
    { canvas: canvasOrder, svg: svgOrder } );

check( svgOrder.indexOf('stackedRearFace') !== -1 &&
  svgOrder.indexOf('stackedRearFace') <
  svgOrder.indexOf('stackedFrontFace'),
'z-stacked faces paint rear layer before front layer' );

check( svgOrder.indexOf('cylinderSurfaceGroup') !== -1 &&
  svgOrder.indexOf('cylinderRearBase') <
  svgOrder.indexOf('cylinderFrontBase'),
'cylinder surface and sorted bases have a stable internal order' );

check( svgOrder.indexOf('backfaceCulledFace') === -1 &&
  canvasOrder.indexOf('backfaceCulledFace') === -1,
'backface-culled face is absent from both backends' );

check( svgOrder.indexOf('backfaceVisibleFace') !== -1 &&
  canvasOrder.indexOf('backfaceVisibleFace') !== -1,
'front-facing backface:false face is present in both backends' );

console.log('\nIndependent build determinism:');
var secondScene = fixedScene.buildScene();
secondScene.root.updateGraph();
var secondSvgRoot = harness.createMockSvgRoot();
secondScene.root.renderGraphSvg( secondSvgRoot );
harness.collectItems( secondScene.root, [] ).forEach( function( item ) {
  if ( item.svgElement && item.testLabel ) {
    item.svgElement.testLabel = item.testLabel;
  }
} );
var secondSvgRecords = harness.getSvgRecords( secondSvgRoot );
var secondOrder = secondSvgRecords.map( function( record ) {
  return record.label;
} );
check( deepEqual( svgOrder, secondOrder ),
    'layer order is identical across independent scene builds' );

console.log('\nIllustration entry-point integration:');
global.window = global.window || {
  devicePixelRatio: 1,
  addEventListener: function() {},
  removeEventListener: function() {},
};

var illustrationCanvasScene = fixedScene.buildScene();
var illustrationCanvasContext = harness.createTraceContext();
var mockCanvasElement = {
  nodeName: 'CANVAS',
  width: 760,
  height: 560,
  style: {},
  getContext: function() {
    return illustrationCanvasContext;
  },
};
var canvasIllustration = new Zdog.Illustration({
  element: mockCanvasElement,
  zoom: 2,
});
canvasIllustration.addChild( illustrationCanvasScene.root );
canvasIllustration.updateRenderGraph();

var illustrationSvgRoot = harness.createMockSvgRoot();
illustrationSvgRoot.setAttribute( 'width', '760' );
illustrationSvgRoot.setAttribute( 'height', '560' );
var svgIllustrationScene = fixedScene.buildScene();
var svgIllustration = new Zdog.Illustration({
  element: illustrationSvgRoot,
  zoom: 2,
});
svgIllustration.addChild( svgIllustrationScene.root );
svgIllustration.updateRenderGraph();

harness.collectItems( svgIllustrationScene.root, [] ).forEach( function( item ) {
  if ( item.svgElement && item.testLabel ) {
    item.svgElement.testLabel = item.testLabel;
  }
} );
var illustrationSvgRecords = harness.getSvgRecords( illustrationSvgRoot );
var illustrationSvgOrder = illustrationSvgRecords.map( function( record ) {
  return record.label;
} );
var illustrationCanvasMatcher = harness.createLabelMatcher( illustrationCanvasScene );
var illustrationCanvasRecords = harness.getCanvasRecords(
    illustrationCanvasContext, illustrationCanvasMatcher
);
var illustrationCanvasOrder = illustrationCanvasRecords.map( function( record ) {
  return record.label;
} );
check( illustrationCanvasContext.paths.length === svgRecords.length,
    'Illustration Canvas emits the same number of paths as direct rendering' );
check( deepEqual( illustrationSvgOrder, svgOrder ),
    'Illustration SVG entry point preserves the compared layer order' );
check( deepEqual( illustrationCanvasOrder, svgOrder ),
    'Illustration Canvas entry point preserves the compared layer order' );
check( illustrationSvgRoot.attributes.viewBox === '-190 -140 380 280',
    'SVG Illustration viewBox matches the centered zoom-2 fixed view' );

console.log('\nCylinder surface modes and option synchronization:');

function renderSimpleCylinder( options ) {
  var root = new Zdog.Anchor();
  var cylinder = new Zdog.Cylinder( Zdog.extend( { addTo: root }, options ) );
  root.updateGraph();
  var ctx = harness.createTraceContext();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  root.renderGraphCanvas( ctx );
  var svg = harness.createMockSvgRoot();
  root.renderGraphSvg( svg );
  return { cylinder: cylinder, ctx: ctx, svg: svg };
}

var filledCylinder = renderSimpleCylinder({
  diameter: 40,
  length: 20,
  rotate: { y: Math.PI / 6 },
  stroke: false,
  fill: true,
  color: '#E62',
  backface: true,
});
var filledSurfacePath = filledCylinder.ctx.paths[0];
var filledSurfaceEvent = filledSurfacePath.strokes[0];
var filledSvgSurface = filledCylinder.svg.children[0];
check( filledSurfacePath.commands.length === 2 &&
  filledSurfacePath.commands[0][0] === 'M' &&
  filledSurfacePath.commands[1][0] === 'L',
'default filled Cylinder keeps the shared centerline surface path' );
check( filledSurfaceEvent.lineWidth === 40 &&
  filledSurfaceEvent.lineCap === 'butt',
'filled Cylinder keeps its butt-capped surface stroke width' );
check( filledSvgSurface.attributes['stroke-width'] === '40' &&
  filledSvgSurface.attributes['stroke-linecap'] === 'butt',
'SVG filled Cylinder surface matches Canvas width and butt cap' );

var hollowCylinder = renderSimpleCylinder({
  diameter: 40,
  length: 20,
  rotate: { y: Math.PI / 6 },
  stroke: 4,
  fill: false,
  color: '#E62',
  backface: true,
});
var hollowSurfacePath = hollowCylinder.ctx.paths[0];
var hollowSurfaceEvent = hollowSurfacePath.strokes[0];
var hollowSvgSurface = hollowCylinder.svg.children[0];
check( hollowSurfacePath.commands.filter( function( command ) {
  return command[0] === 'M';
} ).length === 2,
'stroke-only Cylinder emits two tangent edge subpaths' );
check( hollowSurfaceEvent.lineWidth === 4 &&
  hollowSurfaceEvent.lineCap === 'round',
'hollow Cylinder uses the public stroke width and round endpoints' );
check( hollowSvgSurface.attributes['stroke-width'] === '4' &&
  hollowSvgSurface.attributes['stroke-linecap'] === 'round' &&
  ( hollowSvgSurface.attributes.d.match( /M/g ) || [] ).length === 2,
'SVG hollow Cylinder edges match Canvas stroke and round caps' );

var coloredCylinder = new Zdog.Cylinder({
  diameter: 10,
  length: 10,
  backface: '#C25',
  frontFace: '#EA0',
});
check( coloredCylinder.frontBase.backface === '#EA0' &&
  coloredCylinder.rearBase.backface === '#C25',
'Cylinder frontFace and backface map to the correct base options' );
coloredCylinder.backface = false;
check( coloredCylinder.rearBase.backface === false &&
  coloredCylinder.frontBase.backface === '#EA0',
'runtime backface updates the rear base while preserving explicit frontFace' );
coloredCylinder.frontFace = '#123456';
check( coloredCylinder.frontBase.backface === '#123456' &&
  coloredCylinder.rearBase.backface === false,
'runtime frontFace updates only the front base' );

var cullCylinder = new Zdog.Cylinder({
  diameter: 10,
  length: 10,
  backface: true,
});
cullCylinder.backface = false;
check( cullCylinder.frontBase.backface === false &&
  cullCylinder.rearBase.backface === false,
'Cylinder backface:false synchronizes both bases when no frontFace is set' );

console.log('\nEqual-depth layer tie-break:');
var tieRoot = new Zdog.Anchor();
var tieOptions = { addTo: tieRoot, translate: { z: 0 }, stroke: 2 };
var tieA = new Zdog.Shape( Zdog.extend( { color: '#F00' }, tieOptions ) );
var tieB = new Zdog.Shape( Zdog.extend( { color: '#0F0' }, tieOptions ) );
var tieC = new Zdog.Shape( Zdog.extend( { color: '#00F' }, tieOptions ) );
tieRoot.updateGraph();
check( tieRoot.flatGraph.indexOf( tieA ) < tieRoot.flatGraph.indexOf( tieB ) &&
  tieRoot.flatGraph.indexOf( tieB ) < tieRoot.flatGraph.indexOf( tieC ),
'equal sort values retain construction order through the id tie-break' );
check( Zdog.Anchor.shapeSorter( { sortValue: 0 }, { sortValue: 0 } ) === 0 &&
  Zdog.Anchor.shapeSorter( { sortValue: 0 }, { sortValue: 0 } ) === 0,
'shapeSorter remains compatible with plain equal-sort objects' );
check( Zdog.Anchor.shapeSorter( { sortValue: 1, id: 2 }, { sortValue: 1, id: 1 } ) > 0 &&
  Zdog.Anchor.shapeSorter( { sortValue: 1, id: 1 }, { sortValue: 1, id: 2 } ) < 0,
'shapeSorter uses id only as the equal-value tie-break' );

var ellipseOptionKeys = Zdog.Ellipse.optionKeys;
var duplicateOptionKeys = ellipseOptionKeys.filter( function( key, index ) {
  return ellipseOptionKeys.indexOf( key ) !== index;
} );
check( duplicateOptionKeys.length === 0 &&
  Zdog.Shape.optionKeys.indexOf('stroke') !== -1 &&
  Zdog.Cylinder.optionKeys.indexOf('frontFace') !== -1 &&
  Zdog.RoundedRect.optionKeys.indexOf('cornerRadius') !== -1,
'public graphics options remain registered without duplicate subclass keys' );

console.log('\nEdge, stroke, and bounds parity:');
var labels = Object.keys( svgByLabel ).sort();
var maxCenterBoundsDelta = 0;
var maxInkBoundsDelta = 0;
var edgeMismatches = [];
var styleMismatches = [];
var boundsRows = [];

labels.forEach( function( label ) {
  var svgRecord = svgByLabel[ label ];
  var canvasRecord = canvasByLabel[ label ];

  if ( !canvasRecord ) {
    edgeMismatches.push({ label: label, reason: 'missing Canvas record' });
    return;
  }

  if ( !deepEqual( canvasRecord.commands, svgRecord.commands ) ) {
    edgeMismatches.push({
      label: label,
      reason: 'path commands differ after 3-decimal normalization',
      canvas: canvasRecord.commands,
      svg: svgRecord.commands,
    });
  }

  var styleDifferences = [];
  if ( canvasRecord.stroke !== svgRecord.stroke ) {
    styleDifferences.push({
      property: 'stroke',
      canvas: canvasRecord.stroke,
      svg: svgRecord.stroke,
    });
  }
  if ( canvasRecord.strokeWidth !== svgRecord.strokeWidth ) {
    styleDifferences.push({
      property: 'strokeWidth',
      canvas: canvasRecord.strokeWidth,
      svg: svgRecord.strokeWidth,
    });
  }
  if ( canvasRecord.lineCap !== svgRecord.lineCap ) {
    styleDifferences.push({
      property: 'lineCap',
      canvas: canvasRecord.lineCap,
      svg: svgRecord.lineCap,
    });
  }
  if ( hasPathJoin( svgRecord.commands ) &&
    canvasRecord.lineJoin !== svgRecord.lineJoin ) {
    styleDifferences.push({
      property: 'lineJoin',
      canvas: canvasRecord.lineJoin,
      svg: svgRecord.lineJoin,
    });
  }
  if ( canvasRecord.fill !== svgRecord.fill ) {
    styleDifferences.push({
      property: 'fill',
      canvas: canvasRecord.fill,
      svg: svgRecord.fill,
    });
  }
  if ( styleDifferences.length ) {
    styleMismatches.push({ label: label, differences: styleDifferences });
  }

  var centerDelta = boundsDelta( canvasRecord.centerBounds, svgRecord.centerBounds );
  var inkDelta = boundsDelta( canvasRecord.inkBounds, svgRecord.inkBounds );
  maxCenterBoundsDelta = Math.max( maxCenterBoundsDelta, centerDelta );
  maxInkBoundsDelta = Math.max( maxInkBoundsDelta, inkDelta );
  boundsRows.push({
    label: label,
    canvasCenterBounds: canvasRecord.centerBounds,
    svgCenterBounds: svgRecord.centerBounds,
    centerBoundsDelta: harness.round3( centerDelta ),
    canvasInkBounds: canvasRecord.inkBounds,
    svgInkBounds: svgRecord.inkBounds,
    inkBoundsDelta: harness.round3( inkDelta ),
  });
} );

check( edgeMismatches.length === 0,
    'normalized edge commands match for every labeled layer',
    edgeMismatches.slice( 0, 3 ) );

check( styleMismatches.length === 0,
    'stroke color, width, cap, join, and fill match',
    styleMismatches.slice( 0, 3 ) );

check( maxCenterBoundsDelta <= 0.001,
    'centerline bounding boxes match within SVG rounding (max delta ' +
    maxCenterBoundsDelta + ')' );

check( maxInkBoundsDelta <= 0.001,
    'stroked ink bounding boxes match within SVG rounding (max delta ' +
    maxInkBoundsDelta + ')' );

var canvasGlobalInk = harness.unionBounds( canvasRecords.map( function( record ) {
  return record.inkBounds;
} ) );
var svgGlobalInk = harness.unionBounds( svgRecords.map( function( record ) {
  return record.inkBounds;
} ) );
var globalDelta = boundsDelta( canvasGlobalInk, svgGlobalInk );
check( globalDelta <= 0.001,
    'global ink bounding boxes match (delta ' + globalDelta + ')',
    { canvas: canvasGlobalInk, svg: svgGlobalInk } );

console.log('\nBackface decisions:');
var backfaceRows = harness.collectItems( scene.root, [] )
  .filter( function( item ) {
    return item.testLabel && item.isFacingBack !== undefined;
  } )
  .map( function( item ) {
    return {
      label: item.testLabel,
      sortValue: item.sortValue,
      isFacingBack: item.isFacingBack,
      backfaceOption: item.backface,
      canvasRendered: canvasOrder.indexOf( item.testLabel ) !== -1,
      svgRendered: svgOrder.indexOf( item.testLabel ) !== -1,
    };
  } );
backfaceRows.forEach( function( row ) {
  console.log( '  ' + row.label + ': facingBack=' + row.isFacingBack +
    ', backface=' + row.backfaceOption + ', canvas=' + row.canvasRendered +
    ', svg=' + row.svgRendered );
  check( row.canvasRendered === row.svgRendered,
      'backface decision is identical for ' + row.label );
} );

console.log('\nBounding boxes:');
boundsRows.forEach( function( row ) {
  console.log( '  ' + row.label + ': center delta=' + row.centerBoundsDelta +
    ', ink delta=' + row.inkBoundsDelta );
} );
console.log( '  global Canvas ink: ' + JSON.stringify( canvasGlobalInk ) );
console.log( '  global SVG ink:    ' + JSON.stringify( svgGlobalInk ) );

var outputDir = path.join( __dirname, 'output' );
if ( !fs.existsSync( outputDir ) ) {
  fs.mkdirSync( outputDir, { recursive: true } );
}

var view = scene.view;
var svgDocument = '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<svg xmlns="http://www.w3.org/2000/svg" width="' + ( view.width * view.zoom ) +
  '" height="' + ( view.height * view.zoom ) + '" viewBox="' +
  ( -view.width / 2 ) + ' ' + ( -view.height / 2 ) + ' ' +
  view.width + ' ' + view.height + '">\n' +
  '<rect x="' + ( -view.width / 2 ) + '" y="' + ( -view.height / 2 ) +
  '" width="' + view.width + '" height="' + view.height +
  '" fill="#ffffff"/>\n' +
  harness.serializeChildren( svgRoot.children ) + '\n</svg>\n';
fs.writeFileSync( path.join( outputDir, 'fixed-scene.svg' ), svgDocument );

var report = {
  scene: 'zdog fixed multi-layer parity scene v1',
  checks: checks,
  failureCount: failures.length,
  order: {
    canvas: canvasOrder,
    svg: svgOrder,
  },
  backface: backfaceRows,
  bounds: boundsRows,
  globalInkBounds: {
    canvas: canvasGlobalInk,
    svg: svgGlobalInk,
    delta: harness.round3( globalDelta ),
  },
  canvasRecords: canvasRecords,
  svgRecords: svgRecords,
  failures: failures,
};
fs.writeFileSync( path.join( outputDir, 'cross-backend-report.json' ),
    JSON.stringify( report, null, 2 ) + '\n' );

console.log( '\nWrote ' + path.join( outputDir, 'fixed-scene.svg' ) );
console.log( 'Wrote ' + path.join( outputDir, 'cross-backend-report.json' ) );

if ( failures.length ) {
  console.log( '\n' + failures.length + ' parity check(s) FAILED' );
  process.exitCode = 1;
} else {
  console.log( '\nAll ' + checks + ' parity checks passed' );
}
