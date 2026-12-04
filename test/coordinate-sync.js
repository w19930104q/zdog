/* eslint-env node */
/**
 * Fixed-size / pixel-ratio coordinate synchronization checks for
 * Canvas and SVG Illustration renderers.
 *
 * The DOM and 2D context are intentionally small mocks: this test verifies
 * the shared coordinate math, resize/callback ordering, observer refresh,
 * and drag rotation parity without requiring a browser or test framework.
 */

function MockElement( tagName ) {
  this.tagName = tagName;
  this.nodeName = String( tagName ).toUpperCase();
  this.attributes = {};
  this.style = {};
  this.children = [];
  this.width = 0;
  this.height = 0;
  this.rect = null;
  this.listeners = {};
}

Object.defineProperty( MockElement.prototype, 'firstChild', {
  get: function() {
    return this.children[0] || null;
  },
} );

MockElement.prototype.setAttribute = function( name, value ) {
  this.attributes[ name ] = String( value );
};

MockElement.prototype.getAttribute = function( name ) {
  return Object.prototype.hasOwnProperty.call( this.attributes, name ) ?
    this.attributes[ name ] : null;
};

MockElement.prototype.removeAttribute = function( name ) {
  delete this.attributes[ name ];
};

MockElement.prototype.appendChild = function( child ) {
  this.children.push( child );
  return child;
};

MockElement.prototype.removeChild = function( child ) {
  var index = this.children.indexOf( child );
  if ( index !== -1 ) {
    this.children.splice( index, 1 );
  }
  return child;
};

MockElement.prototype.addEventListener = function( type, handler ) {
  if ( !this.listeners[ type ] ) {
    this.listeners[ type ] = [];
  }
  this.listeners[ type ].push( handler );
};

MockElement.prototype.removeEventListener = function() {};

MockElement.prototype.getBoundingClientRect = function() {
  return this.rect || {
    width: this.width,
    height: this.height,
    left: 0,
    top: 0,
  };
};

function MockContext() {
  this.transforms = [];
  this.lineCap = '';
  this.lineJoin = '';
  this.fillStyle = '';
  this.strokeStyle = '';
  this.lineWidth = 1;
}

MockContext.prototype.translate = function( x, y ) {
  this.transforms.push({ name: 'translate', args: [ x, y ] });
};

MockContext.prototype.scale = function( x, y ) {
  this.transforms.push({ name: 'scale', args: [ x, y ] });
};

[
  'clearRect', 'save', 'restore', 'beginPath', 'moveTo', 'lineTo',
  'bezierCurveTo', 'closePath', 'stroke', 'fill', 'arc',
].forEach( function( method ) {
  MockContext.prototype[ method ] = function() {};
} );

function createCanvas( width, height ) {
  var element = new MockElement('canvas');
  element.width = width;
  element.height = height;
  element.rect = { width: width, height: height, left: 0, top: 0 };
  element.ctx = new MockContext();
  element.getContext = function() {
    return element.ctx;
  };
  return element;
}

function createSvg( width, height ) {
  var element = new MockElement('svg');
  element.rect = { width: width, height: height, left: 0, top: 0 };
  return element;
}

var windowListeners = {};
global.window = {
  devicePixelRatio: 1,
  innerWidth: 1200,
  innerHeight: 800,
  PointerEvent: function() {},
  addEventListener: function( type, handler ) {
    if ( !windowListeners[ type ] ) {
      windowListeners[ type ] = [];
    }
    windowListeners[ type ].push( handler );
  },
  removeEventListener: function() {},
  listeners: windowListeners,
};

global.document = {
  createElementNS: function( namespaceURI, tagName ) {
    return new MockElement( tagName );
  },
};

function MockResizeObserver( observerCallback ) {
  this.resizeCallback = observerCallback;
  this.observed = [];
  this.unobserved = [];
}

MockResizeObserver.prototype.observe = function( element ) {
  this.observed.push( element );
};

MockResizeObserver.prototype.unobserve = function( element ) {
  this.unobserved.push( element );
};

global.ResizeObserver = MockResizeObserver;

var Zdog = require('../js/index.js');
var TAU = Zdog.TAU;
var failures = [];
var checks = 0;

function check( condition, message ) {
  checks += 1;
  if ( condition ) {
    console.log( '  ok - ' + message );
  } else {
    failures.push( message );
    console.log( '  FAIL - ' + message );
  }
}

function approximately( actual, expected, tolerance ) {
  return Math.abs( actual - expected ) <= ( tolerance || 1e-8 );
}

function createModel() {
  var model = new Zdog.Anchor();
  new Zdog.Rect({
    addTo: model,
    width: 40,
    height: 20,
    stroke: 2,
    fill: true,
    color: '#F00',
  });
  new Zdog.Shape({
    addTo: model,
    translate: { x: 30, y: -20 },
    stroke: 6,
    color: '#00F',
  });
  model.updateGraph();
  return model;
}

function collectPoints( model ) {
  var points = [];
  model.flatGraph.forEach( function( item ) {
    if ( !item.pathCommands ) {
      return;
    }
    item.pathCommands.forEach( function( command ) {
      command.renderPoints.forEach( function( point ) {
        if ( isFinite( point.x ) && isFinite( point.y ) ) {
          points.push({ x: point.x, y: point.y });
        }
      } );
    } );
  } );
  return points;
}

function getTransformCall( illo, name ) {
  var calls = illo.ctx.transforms.filter( function( call ) {
    return call.name === name;
  } );
  return calls[ calls.length - 1 ];
}

function parseViewBox( svg ) {
  return svg.attributes.viewBox.split(' ').map( Number );
}

function mapCanvasPoint( point, canvasIllo ) {
  var translate = getTransformCall( canvasIllo, 'translate' );
  var scale = getTransformCall( canvasIllo, 'scale' );
  var bitmapX = translate.args[0] + point.x * scale.args[0];
  var bitmapY = translate.args[1] + point.y * scale.args[1];
  var rect = canvasIllo.element.getBoundingClientRect();
  return {
    x: bitmapX / canvasIllo.element.width * rect.width,
    y: bitmapY / canvasIllo.element.height * rect.height,
  };
}

function mapSvgPoint( point, svgIllo ) {
  var viewBox = parseViewBox( svgIllo.element );
  var rect = svgIllo.element.getBoundingClientRect();
  return {
    x: ( point.x - viewBox[0] ) / viewBox[2] * rect.width,
    y: ( point.y - viewBox[1] ) / viewBox[3] * rect.height,
  };
}

function dragOnce( illo, dx, dy, dragCallbackCalls ) {
  var dragModel = new Zdog.Anchor();
  illo.dragRotate = dragModel;
  if ( dragCallbackCalls ) {
    illo.onDragMove = function( pointer, moveX, moveY ) {
      dragCallbackCalls.push({
        pointer: pointer,
        moveX: moveX,
        moveY: moveY,
      });
    };
  }
  var event = { preventDefault: function() {} };
  illo.dragStart( event, { pageX: 0, pageY: 0 } );
  illo.dragMove( event, { pageX: dx, pageY: dy } );
  var angle = { x: dragModel.rotate.x, y: dragModel.rotate.y };
  illo.dragEnd( event );
  return angle;
}

console.log('fixed size and pixel-ratio sequence:');

var sequence = [
  { width: 320, height: 240, pixelRatio: 1, zoom: 1 },
  { width: 320, height: 240, pixelRatio: 1.25, zoom: 1 },
  { width: 320, height: 240, pixelRatio: 1.5, zoom: 2 },
  { width: 240, height: 320, pixelRatio: 2, zoom: 2 },
  { width: 400, height: 200, pixelRatio: 3, zoom: 1.5 },
];

var firstCase = sequence[0];
var canvasElement = createCanvas( firstCase.width, firstCase.height );
var svgElement = createSvg( firstCase.width, firstCase.height );
var canvasIllo = new Zdog.Illustration({
  element: canvasElement,
  resize: false,
  zoom: firstCase.zoom,
});
var svgIllo = new Zdog.Illustration({
  element: svgElement,
  resize: false,
  zoom: firstCase.zoom,
});
var model = createModel();
var points = collectPoints( model );
var dragCallbackCalls = [];
var sequenceMaxProjectionDelta = 0;
var sequenceMaxAngleDelta = 0;

sequence.forEach( function( testCase, index ) {
  global.window.devicePixelRatio = testCase.pixelRatio;
  canvasElement.rect = { width: testCase.width, height: testCase.height };
  svgElement.rect = { width: testCase.width, height: testCase.height };
  canvasIllo.zoom = testCase.zoom;
  svgIllo.zoom = testCase.zoom;
  canvasIllo.setSize( testCase.width, testCase.height );
  svgIllo.setSize( testCase.width, testCase.height );
  canvasElement.ctx.transforms.length = 0;

  canvasIllo.renderGraph( model );
  svgIllo.renderGraph( model );

  var expectedCanvasWidth = testCase.width * testCase.pixelRatio;
  var expectedCanvasHeight = testCase.height * testCase.pixelRatio;
  check( canvasElement.width === expectedCanvasWidth &&
      canvasElement.height === expectedCanvasHeight,
  'case ' + index + ': Canvas backing uses ' + testCase.pixelRatio + 'x pixel ratio' );

  var translate = getTransformCall( canvasIllo, 'translate' );
  var scale = getTransformCall( canvasIllo, 'scale' );
  check( translate && approximately( translate.args[0],
      testCase.width * testCase.pixelRatio / 2 ) &&
      approximately( translate.args[1],
          testCase.height * testCase.pixelRatio / 2 ),
  'case ' + index + ': Canvas center is in backing pixels' );
  check( scale && approximately( scale.args[0],
      testCase.pixelRatio * testCase.zoom ) &&
      approximately( scale.args[1], testCase.pixelRatio * testCase.zoom ),
  'case ' + index + ': Canvas scale combines pixel ratio and zoom' );

  var viewBox = parseViewBox( svgElement );
  check( approximately( viewBox[0], -testCase.width / ( 2 * testCase.zoom ) ) &&
      approximately( viewBox[1], -testCase.height / ( 2 * testCase.zoom ) ) &&
      approximately( viewBox[2], testCase.width / testCase.zoom ) &&
      approximately( viewBox[3], testCase.height / testCase.zoom ),
  'case ' + index + ': SVG viewBox shares the centered Zdog coordinate frame' );

  var caseProjectionDelta = 0;
  points.forEach( function( point ) {
    var canvasPoint = mapCanvasPoint( point, canvasIllo );
    var svgPoint = mapSvgPoint( point, svgIllo );
    caseProjectionDelta = Math.max( caseProjectionDelta,
        Math.abs( canvasPoint.x - svgPoint.x ),
        Math.abs( canvasPoint.y - svgPoint.y ) );
  } );
  sequenceMaxProjectionDelta = Math.max(
      sequenceMaxProjectionDelta,
      caseProjectionDelta
  );
  check( caseProjectionDelta < 1e-7,
      'case ' + index + ': Canvas and SVG projected bounding coordinates match' );

  var canvasAngle = dragOnce( canvasIllo, 60, -30, dragCallbackCalls );
  var svgAngle = dragOnce( svgIllo, 60, -30, dragCallbackCalls );
  var angleDelta = Math.max( Math.abs( canvasAngle.x - svgAngle.x ),
      Math.abs( canvasAngle.y - svgAngle.y ) );
  sequenceMaxAngleDelta = Math.max( sequenceMaxAngleDelta, angleDelta );
  var displaySize = Math.min( testCase.width, testCase.height );
  check( approximately( canvasAngle.x, -( -30/displaySize ) * TAU ) &&
      approximately( canvasAngle.y, -( 60/displaySize ) * TAU ),
  'case ' + index + ': drag rotation keeps the original min-dimension mapping' );
  check( angleDelta < 1e-12,
      'case ' + index + ': equal drag distances produce equal Canvas/SVG rotations' );
} );

check( sequenceMaxProjectionDelta < 1e-7,
    'all fixed-size/DPR/zoom bounding-box projections agree' );
check( sequenceMaxAngleDelta < 1e-12,
    'all fixed-size/DPR sequences have zero Canvas/SVG rotation difference' );
check( dragCallbackCalls.length === sequence.length * 2 &&
    dragCallbackCalls[ dragCallbackCalls.length - 1 ].moveX === 60 &&
    dragCallbackCalls[ dragCallbackCalls.length - 1 ].moveY === -30 &&
    dragCallbackCalls[ dragCallbackCalls.length - 1 ].pointer.pageX === 60,
'onDragMove still receives (pointer, moveX, moveY)' );

console.log('resize callback and ResizeObserver synchronization:');

global.window.devicePixelRatio = 1;
var resizeCalls = [];
function onResize( width, height ) {
  resizeCalls.push({ width: width, height: height, zoomBefore: this.zoom });
  this.zoom = Math.min( width, height ) / 100;
  resizeCalls[ resizeCalls.length - 1 ].zoomAfter = this.zoom;
}

var resizeCanvasElement = createCanvas( 320, 240 );
var resizeSvgElement = createSvg( 320, 240 );
var resizeCanvasIllo = new Zdog.Illustration({
  element: resizeCanvasElement,
  resize: true,
  zoom: 1,
  onResize: onResize,
});
var resizeSvgIllo = new Zdog.Illustration({
  element: resizeSvgElement,
  resize: true,
  zoom: 1,
  onResize: onResize,
});

check( resizeCalls.length === 2 && resizeCalls[0].width === 320 &&
    resizeCalls[0].height === 240 && resizeCalls[0].zoomAfter === 2.4 &&
    resizeCalls[1].width === 320 && resizeCalls[1].height === 240,
'onResize still receives rounded measured (width, height) once per illustration' );
check( approximately( resizeSvgIllo.zoom, 2.4 ) &&
    parseViewBox( resizeSvgElement ).slice( 0, 2 )
      .join(',') ===
    '-66.66666666666667,-50',
'SVG viewBox is reapplied after the resize callback changes zoom' );

resizeCanvasIllo.resizeObserver.resizeCallback();
resizeSvgIllo.resizeObserver.resizeCallback();
check( resizeCalls.length === 2,
    'initial ResizeObserver notification does not duplicate onResize' );

global.window.devicePixelRatio = 2;
resizeCanvasElement.rect = { width: 260, height: 200 };
resizeSvgElement.rect = { width: 260, height: 200 };
resizeCanvasIllo.resizeListener();
resizeSvgIllo.resizeListener();

check( resizeCalls.length === 4 && resizeCalls[2].width === 260 &&
    resizeCalls[2].height === 200 && resizeCalls[2].zoomAfter === 2 &&
    resizeCalls[3].zoomAfter === 2,
'window resize passes new fixed dimensions to unchanged callback signature' );
check( resizeCanvasElement.width === 520 && resizeCanvasElement.height === 400,
    'Canvas refreshes backing store when devicePixelRatio changes' );
check( parseViewBox( resizeSvgElement ).join(' ') === '-65 -50 130 100',
    'SVG crop box uses the callback-updated zoom after window resize' );

resizeCanvasElement.rect = { width: 220, height: 240 };
resizeSvgElement.rect = { width: 220, height: 240 };
resizeCanvasIllo.resizeObserver.resizeCallback();
resizeSvgIllo.resizeObserver.resizeCallback();

check( resizeCalls.length === 6 && resizeCalls[4].width === 220 &&
    resizeCalls[4].height === 240 && resizeCalls[4].zoomAfter === 2.2,
'element-only sidebar resize triggers the same measured resize callback' );
var sidebarViewBox = parseViewBox( resizeSvgElement );
check( approximately( sidebarViewBox[0], -50 ) &&
    approximately( sidebarViewBox[1], -240 / ( 2 * 2.2 ) ) &&
    approximately( sidebarViewBox[2], 220/2.2 ) &&
    approximately( sidebarViewBox[3], 240/2.2 ),
'sidebar resize keeps Canvas/SVG coordinate frame centered and shared' );

resizeCanvasIllo.setResize( false );
check( resizeCanvasIllo.resizeObserver.unobserved.indexOf( resizeCanvasElement ) !== -1,
    'setResize(false) disconnects element observation' );

console.log('default API compatibility:');
var defaultCanvas = createCanvas( 100, 100 );
var defaultIllustration = new Zdog.Illustration({ element: defaultCanvas });
check( defaultIllustration.zoom === 1, 'default zoom remains 1' );
check( typeof defaultIllustration.onResize === 'function' &&
    typeof defaultIllustration.onDragMove === 'function',
'default callback hooks remain functions' );

console.log( '\n' + checks + ' checks, ' + failures.length + ' failures' );
if ( failures.length ) {
  console.log( failures.join('\n') );
  process.exitCode = 1;
} else {
  console.log('coordinate sync checks passed');
}
