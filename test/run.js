/* eslint-env node */
/**
 * Fixed add/remove/move sequence for assembly preview graph caching.
 *
 * The sequence builds one Zdog root and one sortable assembly Group, then
 * performs two same-frame structural batches. Each frame records:
 *   - calls to Anchor/Group.flatGraph rebuilders
 *   - comparator activity (Z sorting still runs while animating)
 *   - the cached graph layer order and the actual SVG paint order
 *
 * The expected behavior is that all mutations in a batch coalesce into one
 * commit, static/animation-only frames reuse the cached graph arrays, and
 * the final parent links and Z order are correct immediately.
 */

var fs = require('fs');
var path = require('path');
var Zdog = require('../js/index.js');

var failures = [];

function check( condition, message ) {
  if ( condition ) {
    console.log( '  ok - ' + message );
  } else {
    failures.push( message );
    console.log( '  FAIL - ' + message );
  }
}

// ----- minimal SVG DOM for render-order verification ----- //

function MockSvgElement( tagName ) {
  this.tagName = tagName;
  this.attributes = {};
  this.children = [];
}

MockSvgElement.prototype.setAttribute = function( name, value ) {
  this.attributes[ name ] = String( value );
};

MockSvgElement.prototype.appendChild = function( child ) {
  this.children.push( child );
};

function installMockDocument() {
  global.document = {
    createElementNS: function( namespaceURI, tagName ) {
      return new MockSvgElement( tagName );
    },
  };
}

// ----- fixed scene ----- //

function createPart( name, z, parent, items ) {
  var item = new Zdog.Shape({
    addTo: parent,
    stroke: 8,
    color: name,
    translate: { z: z },
  });
  item.testLabel = name;
  items[ name ] = item;
  return item;
}

function buildAssembly() {
  var items = {};

  var root = new Zdog.Anchor();
  root.testLabel = 'root';
  items.root = root;

  var preview = new Zdog.Group({
    addTo: root,
    updateSort: true,
  });
  preview.testLabel = 'preview';
  items.preview = preview;

  // An ordinary Anchor flattens its children into the preview graph. It is
  // used as the old parent for the fixed move sequence.
  var socket = new Zdog.Anchor({ addTo: preview });
  socket.testLabel = 'socket';
  items.socket = socket;

  createPart( 'oldTopA', 40, preview, items );
  createPart( 'oldTopB', 30, preview, items );
  createPart( 'oldTopC', 20, preview, items );
  createPart( 'keptMid', 18, preview, items );
  createPart( 'sharedBolt', 5, socket, items );

  return {
    root: root,
    preview: preview,
    socket: socket,
    items: items,
  };
}

// ----- cache and sort instrumentation ----- //

function createMeter() {
  var counts = {
    anchorRebuilds: 0,
    groupRebuilds: 0,
    sorterComparisons: 0,
  };

  var anchorUpdateFlatGraph = Zdog.Anchor.prototype.updateFlatGraph;
  var groupUpdateFlatGraph = Zdog.Group.prototype.updateFlatGraph;
  var shapeSorter = Zdog.Anchor.shapeSorter;

  Zdog.Anchor.prototype.updateFlatGraph = function() {
    counts.anchorRebuilds += 1;
    return anchorUpdateFlatGraph.apply( this, arguments );
  };

  Zdog.Group.prototype.updateFlatGraph = function() {
    counts.groupRebuilds += 1;
    return groupUpdateFlatGraph.apply( this, arguments );
  };

  Zdog.Anchor.shapeSorter = function( a, b ) {
    counts.sorterComparisons += 1;
    return shapeSorter( a, b );
  };

  return {
    counts: counts,
    reset: function() {
      counts.anchorRebuilds = 0;
      counts.groupRebuilds = 0;
      counts.sorterComparisons = 0;
    },
    restore: function() {
      Zdog.Anchor.prototype.updateFlatGraph = anchorUpdateFlatGraph;
      Zdog.Group.prototype.updateFlatGraph = groupUpdateFlatGraph;
      Zdog.Anchor.shapeSorter = shapeSorter;
    },
  };
}

function labelGraphOrder( graph ) {
  return graph.map( function( item ) {
    return item.testLabel || item.constructor.name;
  } );
}

function getRenderOrder( scene, svg ) {
  Object.keys( scene.items ).forEach( function( name ) {
    var item = scene.items[ name ];
    if ( item.svgElement ) {
      item.svgElement.testLabel = name;
    }
  } );
  return svg.children.map( function( element ) {
    return element.testLabel || '(unlabeled)';
  } );
}

function parentLabels( node ) {
  return node.children.map( function( child ) {
    return child.testLabel || child.constructor.name;
  } );
}

// ----- run fixed sequence ----- //

installMockDocument();
var meter = createMeter();
var scene = buildAssembly();
var report = {
  description: 'Fixed assembly add/remove/move commit-cache sequence',
  frames: [],
};

function commitFrame( name, operation ) {
  meter.reset();
  if ( operation ) {
    operation();
  }

  scene.root.updateGraph();

  var svg = new MockSvgElement('svg');
  scene.root.renderGraphSvg( svg );

  var frame = {
    name: name,
    cacheRebuilds: meter.counts.anchorRebuilds + meter.counts.groupRebuilds,
    anchorRebuilds: meter.counts.anchorRebuilds,
    groupRebuilds: meter.counts.groupRebuilds,
    sorterComparisons: meter.counts.sorterComparisons,
    graphOrder: labelGraphOrder( scene.preview.flatGraph ),
    renderOrder: getRenderOrder( scene, svg ),
    previewChildren: parentLabels( scene.preview ),
    socketChildren: parentLabels( scene.socket ),
  };
  report.frames.push( frame );
  return frame;
}

var initial = commitFrame('01-initial');

var batchOneOperations = [
  'hide oldTopA and oldTopB',
  'remove oldTopC',
  'add newLowA z=10',
  'add newLowB z=14',
  'add newLowC z=24',
  'move sharedBolt from socket to preview',
];
report.batchOne = batchOneOperations;

var batchOne = commitFrame( '02-batch-switch', function() {
  scene.items.oldTopA.visible = false;
  scene.items.oldTopB.visible = false;
  scene.items.oldTopC.remove();

  createPart( 'newLowA', 10, scene.preview, scene.items );
  createPart( 'newLowB', 14, scene.preview, scene.items );
  createPart( 'newLowC', 24, scene.preview, scene.items );

  // addChild performs the move: remove from socket, then attach to preview.
  scene.preview.addChild( scene.items.sharedBolt );
} );

var staticFrame = commitFrame('03-static-frame');

var animatedFrame = commitFrame( '04-background-animation', function() {
  scene.root.rotate.y += 0.15;
} );

var batchTwoOperations = [
  'hide newLowC',
  'add futureHigh z=36',
  'move keptMid from preview to socket',
];
report.batchTwo = batchTwoOperations;

var batchTwo = commitFrame( '05-second-batch', function() {
  scene.items.newLowC.visible = false;
  createPart( 'futureHigh', 36, scene.preview, scene.items );

  // Move an existing component back under the socket parent.
  scene.socket.addChild( scene.items.keptMid );
} );

var finalStatic = commitFrame('06-final-static');

meter.restore();

// ----- assertions ----- //

console.log('fixed assembly sequence:');
report.frames.forEach( function( frame ) {
  console.log( '\n' + frame.name );
  console.log( '  cache rebuilds: ' + frame.cacheRebuilds +
    ' (anchor=' + frame.anchorRebuilds + ', group=' +
    frame.groupRebuilds + '), sorter comparisons: ' +
    frame.sorterComparisons );
  console.log( '  graph order:   ' + frame.graphOrder.join(' > ') );
  console.log( '  render order:  ' + frame.renderOrder.join(' > ') );
  console.log( '  preview children: ' + frame.previewChildren.join(', ') );
  console.log( '  socket children:  ' + frame.socketChildren.join(', ') );
} );

console.log('\ninitial layer order:');
check( JSON.stringify( initial.graphOrder ) == JSON.stringify([
  'socket', 'sharedBolt', 'keptMid', 'oldTopC', 'oldTopB', 'oldTopA',
]), 'initial cached graph follows ascending Z with stable ties' );
check( JSON.stringify( initial.renderOrder ) == JSON.stringify([
  'sharedBolt', 'keptMid', 'oldTopC', 'oldTopB', 'oldTopA',
]), 'initial SVG paint order excludes no-op Anchor parents' );
check( initial.cacheRebuilds == 2,
    'initial commit builds root and assembly caches once each' );

console.log('\nsame-frame add/remove/move batch:');
check( batchOne.cacheRebuilds == 2,
    'all six batch mutations coalesce into one root+assembly cache refresh' );
check( batchOne.anchorRebuilds == 1 && batchOne.groupRebuilds == 1,
    'root and assembly each rebuild exactly once at the batch commit' );
check( JSON.stringify( batchOne.graphOrder ) == JSON.stringify([
  'socket', 'sharedBolt', 'newLowA', 'newLowB', 'keptMid',
  'newLowC', 'oldTopB', 'oldTopA',
]), 'batch graph order is the final Z order in the same frame' );
check( JSON.stringify( batchOne.renderOrder ) == JSON.stringify([
  'sharedBolt', 'newLowA', 'newLowB', 'keptMid', 'newLowC',
]), 'hidden old components and removed oldTopC do not paint after batch' );
check( scene.items.sharedBolt.addTo === scene.preview,
    'moved sharedBolt is attached to preview' );
check( scene.socket.children.indexOf( scene.items.sharedBolt ) == -1,
    'old socket parent no longer contains moved sharedBolt' );
check( scene.preview.children.indexOf( scene.items.oldTopC ) == -1,
    'removed oldTopC is detached from preview children' );
check( scene.items.oldTopA.visible === false &&
  scene.items.oldTopB.visible === false,
'multiple visibility switches retain their final state' );

console.log('\nstatic and animation-only frames:');
check( staticFrame.cacheRebuilds == 0,
    'a static frame reuses both cached graph arrays' );
check( JSON.stringify( staticFrame.graphOrder ) ==
  JSON.stringify( batchOne.graphOrder ),
'static frame preserves batch layer order' );
check( JSON.stringify( staticFrame.renderOrder ) ==
  JSON.stringify( batchOne.renderOrder ),
'static frame preserves rendered layer order' );
check( animatedFrame.cacheRebuilds == 0,
    'background rotation does not rebuild the structural graph cache' );
check( animatedFrame.sorterComparisons > 0,
    'animated frame still runs Z sorting for changed transform values' );
check( JSON.stringify( animatedFrame.graphOrder ) ==
  JSON.stringify( batchOne.graphOrder ),
'small rotation preserves the deterministic Z layer sequence' );

console.log('\nsecond structural batch and final stable frame:');
check( batchTwo.cacheRebuilds == 2,
    'second batch also refreshes caches only once at its commit' );
check( JSON.stringify( batchTwo.graphOrder ) == JSON.stringify([
  'socket', 'sharedBolt', 'newLowA', 'newLowB', 'keptMid',
  'newLowC', 'oldTopB', 'futureHigh', 'oldTopA',
]), 'move back under socket preserves flattened Z ordering' );
check( JSON.stringify( batchTwo.renderOrder ) == JSON.stringify([
  'sharedBolt', 'newLowA', 'newLowB', 'keptMid', 'futureHigh',
]), 'second batch render order reflects visibility, addition, and move' );
check( scene.items.keptMid.addTo === scene.socket,
    'keptMid is reattached to socket after the second move' );
check( JSON.stringify( batchTwo.socketChildren ) == JSON.stringify([
  'keptMid',
]), 'socket children contain only the moved component' );
check( finalStatic.cacheRebuilds == 0,
    'final static frame performs no graph rebuild' );
check( JSON.stringify( finalStatic.renderOrder ) ==
  JSON.stringify( batchTwo.renderOrder ),
'final static frame keeps the committed layer order stable' );

console.log('\nequal-depth stability:');
var tieRoot = new Zdog.Anchor();
var tieGroup = new Zdog.Group({
  addTo: tieRoot,
  updateSort: true,
});
[ 'tieA', 'tieB', 'tieC' ].forEach( function( name ) {
  var tiePart = new Zdog.Shape({
    addTo: tieGroup,
    stroke: 4,
    color: name,
    translate: { z: 0 },
  });
  tiePart.testLabel = name;
} );
tieRoot.updateGraph();
var tieOrder = labelGraphOrder( tieGroup.flatGraph );
report.tieOrder = tieOrder;
check( JSON.stringify( tieOrder ) == JSON.stringify([
  'tieA', 'tieB', 'tieC',
]), 'equal-Z components retain fixed creation order' );
check( Zdog.Anchor.shapeSorter( { sortValue: 0, id: 2 },
    { sortValue: 0, id: 1 } ) > 0,
'shapeSorter resolves equal Z by stable id' );

report.summary = {
  structuralCommitFrames: [ initial, batchOne, batchTwo ].length,
  rebuildsOnStructuralFrames: initial.cacheRebuilds +
    batchOne.cacheRebuilds + batchTwo.cacheRebuilds,
  rebuildsOnNonStructuralFrames: staticFrame.cacheRebuilds +
    animatedFrame.cacheRebuilds + finalStatic.cacheRebuilds,
};

var outputDir = path.join( __dirname, 'output' );
if ( !fs.existsSync( outputDir ) ) {
  fs.mkdirSync( outputDir, { recursive: true } );
}
var reportPath = path.join( outputDir, 'graph-commit-report.json' );
fs.writeFileSync( reportPath, JSON.stringify( report, null, 2 ) + '\n' );
console.log( '\nreport written to ' + reportPath );
console.log( 'summary: ' + JSON.stringify( report.summary ) );

if ( failures.length ) {
  console.log( '\n' + failures.length + ' check(s) FAILED' );
  process.exitCode = 1;
} else {
  console.log('\nall graph commit checks passed');
}
