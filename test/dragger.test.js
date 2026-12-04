/* eslint-env node */
/**
 * Dependency-free event ownership tests for Zdog.Dragger.
 *
 * The browser fixture test/pointer-drag.html covers real hit-testing,
 * overlapping controls, rotation and an out-of-bounds release trajectory.
 * This file covers pointer identity, capture bookkeeping, touch identifier
 * matching, surface filtering and legacy mouse/touch fallback paths.
 */

var path = require('path');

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

function createListenerBag() {
  var listeners = {};
  return {
    listeners: listeners,
    addEventListener: function( type, listener ) {
      if ( !listeners[ type ] ) {
        listeners[ type ] = [];
      }
      listeners[ type ].push( listener );
    },
    removeEventListener: function( type, listener ) {
      if ( !listeners[ type ] ) {
        return;
      }
      listeners[ type ] = listeners[ type ].filter( function( item ) {
        return item !== listener;
      } );
    },
  };
}

function createDocument() {
  var bag = createListenerBag();
  bag.querySelector = function() {
    return null;
  };
  return bag;
}

function createElement( ownerDocument ) {
  var listeners = {};
  return {
    nodeType: 1,
    tagName: 'CANVAS',
    id: 'model',
    style: {},
    ownerDocument: ownerDocument,
    listeners: listeners,
    capturedPointerId: null,
    releasedPointerId: null,
    addEventListener: function( type, listener, options ) {
      if ( !listeners[ type ] ) {
        listeners[ type ] = [];
      }
      listeners[ type ].push({ listener: listener, options: options });
    },
    removeEventListener: function( type, listener ) {
      if ( !listeners[ type ] ) {
        return;
      }
      listeners[ type ] = listeners[ type ].filter( function( item ) {
        return item.listener !== listener;
      } );
    },
    contains: function( target ) {
      return target === this;
    },
    getBoundingClientRect: function() {
      return { left: 0, top: 0, right: 400, bottom: 300 };
    },
    setPointerCapture: function( pointerId ) {
      this.capturedPointerId = pointerId;
    },
    releasePointerCapture: function( pointerId ) {
      this.releasedPointerId = pointerId;
      this.capturedPointerId = null;
    },
    hasPointerCapture: function( pointerId ) {
      return this.capturedPointerId === pointerId;
    },
  };
}

function createWindow( mode ) {
  var bag = createListenerBag();
  bag.pageXOffset = 0;
  bag.pageYOffset = 0;
  if ( mode === 'pointer' ) {
    bag.PointerEvent = function PointerEvent() {};
  } else if ( mode === 'touch' ) {
    bag.ontouchstart = function() {};
  }
  return bag;
}

function createEvent( type, overrides ) {
  var event = {
    type: type,
    cancelable: true,
    prevented: false,
    preventDefault: function() {
      this.prevented = true;
    },
  };
  Object.keys( overrides || {} ).forEach( function( key ) {
    event[ key ] = overrides[ key ];
  } );
  return event;
}

function emit( bag, type, event ) {
  ( bag.listeners[ type ] || [] ).slice().forEach( function( listener ) {
    if ( listener && typeof listener.handleEvent === 'function' ) {
      listener.handleEvent( event );
    } else if ( typeof listener === 'function' ) {
      listener( event );
    }
  } );
}

function loadDragger() {
  var modulePath = path.resolve( __dirname, '../js/dragger.js' );
  delete require.cache[ modulePath ];
  return require( modulePath );
}

function createRecorder( Dragger, element, windowObject ) {
  var recorder = {
    starts: [],
    moves: [],
    ends: 0,
    dragger: null,
  };
  recorder.dragger = new Dragger({
    startElement: element,
    onDragStart: function( pointer ) {
      recorder.starts.push( pointer );
    },
    onDragMove: function( pointer, moveX, moveY ) {
      recorder.moves.push({ pointer: pointer, moveX: moveX, moveY: moveY });
    },
    onDragEnd: function() {
      recorder.ends += 1;
    },
  });
  global.window = windowObject;
  global.document = element.ownerDocument;
  return recorder;
}

function testPointerOwnership() {
  console.log('pointer ownership and outside release:');
  var windowObject = createWindow('pointer');
  global.window = windowObject;
  var documentObject = createDocument();
  global.document = documentObject;
  var element = createElement( documentObject );
  var Dragger = loadDragger();
  var recorder = createRecorder( Dragger, element, windowObject );
  var dragger = recorder.dragger;

  var hint = {
    nodeType: 1,
    tagName: 'DIV',
    id: 'hint',
    parentNode: null,
    getAttribute: function() {
      return null;
    },
    hasAttribute: function() {
      return false;
    },
  };
  var down = createEvent( 'pointerdown', {
    pointerId: 7,
    pointerType: 'mouse',
    target: hint,
    clientX: 100,
    clientY: 80,
    pageX: 100,
    pageY: 80,
  } );
  var documentDownListener = documentObject.listeners.pointerdown[0];
  documentDownListener.handleEvent( down );

  check( recorder.starts.length === 1,
      'first press on overlapping hint starts one drag' );
  check( recorder.starts[0] === down,
      'onDragStart receives the first pointer event' );
  check( dragger.dragActive === true && dragger.pointerId === 7,
      'drag owns pointer id 7' );
  check( element.capturedPointerId === 7,
      'model element captures the active pointer' );
  check( down.prevented === false,
      'mouse pointer default is not canceled so mouse callbacks remain' );
  check( windowObject.listeners.keydown === undefined,
      'Dragger adds no keyboard listener' );
  check( windowObject.listeners.gamepadconnected === undefined,
      'Dragger adds no gamepad listener' );

  var move = createEvent( 'pointermove', {
    pointerId: 7,
    pointerType: 'mouse',
    target: element,
    clientX: 500,
    clientY: 400,
    pageX: 500,
    pageY: 400,
  } );
  emit( windowObject, 'pointermove', move );
  check( recorder.moves.length === 1, 'matching pointer move is delivered' );
  check( recorder.moves[0].moveX === 400 && recorder.moves[0].moveY === 320,
      'delta is calculated from first press to outside coordinates' );

  var otherMove = createEvent( 'pointermove', {
    pointerId: 8,
    pointerType: 'mouse',
    pageX: 1,
    pageY: 1,
  } );
  emit( windowObject, 'pointermove', otherMove );
  check( recorder.moves.length === 1, 'second pointer does not join an active drag' );

  var up = createEvent( 'pointerup', {
    pointerId: 7,
    pointerType: 'mouse',
    target: element,
    clientX: 520,
    clientY: 420,
    pageX: 520,
    pageY: 420,
  } );
  emit( windowObject, 'pointerup', up );
  check( recorder.ends === 1, 'release outside model ends drag once' );
  check( dragger.dragActive === false && dragger.pointerId === null,
      'active pointer state is cleared' );
  check( element.releasedPointerId === 7 && element.capturedPointerId === null,
      'pointer capture is released' );
  check( ( windowObject.listeners.pointermove || [] ).length === 0 &&
      ( windowObject.listeners.pointerup || [] ).length === 0 &&
      ( windowObject.listeners.pointercancel || [] ).length === 0,
  'window pointer listeners are removed after release' );

  emit( windowObject, 'pointerup', up );
  check( recorder.ends === 1, 'a duplicate release does not call onDragEnd again' );

  var button = {
    nodeType: 1,
    tagName: 'BUTTON',
    parentNode: null,
    getAttribute: function() {
      return null;
    },
    hasAttribute: function() {
      return false;
    },
  };
  var buttonDown = createEvent( 'pointerdown', {
    pointerId: 11,
    pointerType: 'mouse',
    target: button,
    clientX: 10,
    clientY: 10,
    pageX: 10,
    pageY: 10,
  } );
  documentObject.listeners.pointerdown[0].handleEvent( buttonDown );
  check( recorder.starts.length === 1,
      'press on an interactive sibling control does not start model drag' );

  var outsideHint = {
    nodeType: 1,
    tagName: 'DIV',
    parentNode: null,
    getAttribute: function() {
      return null;
    },
    hasAttribute: function() {
      return false;
    },
  };
  var outsideDown = createEvent( 'pointerdown', {
    pointerId: 12,
    pointerType: 'mouse',
    target: outsideHint,
    clientX: 500,
    clientY: 400,
    pageX: 500,
    pageY: 400,
  } );
  documentObject.listeners.pointerdown[0].handleEvent( outsideDown );
  check( recorder.starts.length === 1,
      'press outside the model rect does not start drag' );
}

function testTouchFallback() {
  console.log('touch identifier fallback:');
  var windowObject = createWindow('touch');
  global.window = windowObject;
  var documentObject = createDocument();
  global.document = documentObject;
  var element = createElement( documentObject );
  var Dragger = loadDragger();
  var recorder = createRecorder( Dragger, element, windowObject );
  var dragger = recorder.dragger;

  var start = createEvent( 'touchstart', {
    changedTouches: [ { identifier: 3, pageX: 10, pageY: 20 } ],
  } );
  dragger.handleEvent( start );
  check( recorder.starts.length === 1,
      'touchstart starts drag from first changed touch' );
  check( dragger.touchIdentifier === 3, 'started touch identifier is remembered' );
  check( start.prevented === true, 'touch start prevents native gesture default' );

  var otherMove = createEvent( 'touchmove', {
    changedTouches: [ { identifier: 9, pageX: 99, pageY: 99 } ],
  } );
  emit( windowObject, 'touchmove', otherMove );
  check( recorder.moves.length === 0, 'move from another finger is ignored' );

  var move = createEvent( 'touchmove', {
    changedTouches: [ { identifier: 3, pageX: 60, pageY: 70 } ],
  } );
  emit( windowObject, 'touchmove', move );
  check( recorder.moves.length === 1 && recorder.moves[0].moveX === 50 &&
      recorder.moves[0].moveY === 50, 'tracked touch move uses matching coordinates' );
  check( move.prevented === true,
      'touch move prevents scrolling while drag owns surface' );

  var otherEnd = createEvent( 'touchend', {
    changedTouches: [ { identifier: 9 } ],
  } );
  emit( windowObject, 'touchend', otherEnd );
  check( recorder.ends === 0 && dragger.dragActive === true,
      'lifting another finger does not end the tracked drag' );

  var end = createEvent( 'touchend', {
    changedTouches: [ { identifier: 3 } ],
  } );
  emit( windowObject, 'touchend', end );
  check( recorder.ends === 1 && dragger.dragActive === false,
      'tracked touch end releases drag' );
  check( ( windowObject.listeners.touchmove || [] ).length === 0 &&
      ( windowObject.listeners.touchend || [] ).length === 0 &&
      ( windowObject.listeners.touchcancel || [] ).length === 0,
  'touch window listeners are removed after end' );
}

function testMouseFallback() {
  console.log('legacy mouse fallback:');
  var windowObject = createWindow('mouse');
  global.window = windowObject;
  var documentObject = createDocument();
  global.document = documentObject;
  var element = createElement( documentObject );
  var Dragger = loadDragger();
  var recorder = createRecorder( Dragger, element, windowObject );

  var down = createEvent( 'mousedown', { pageX: 4, pageY: 6 } );
  recorder.dragger.handleEvent( down );
  check( recorder.starts.length === 1 && down.prevented === true,
      'mousedown starts legacy drag and prevents default' );

  var move = createEvent( 'mousemove', { pageX: 34, pageY: 46 } );
  emit( windowObject, 'mousemove', move );
  check( recorder.moves.length === 1 && recorder.moves[0].moveX === 30 &&
      recorder.moves[0].moveY === 40, 'legacy mouse delta is correct' );

  var up = createEvent( 'mouseup', { pageX: 34, pageY: 46 } );
  emit( windowObject, 'mouseup', up );
  check( recorder.ends === 1, 'legacy mouseup ends drag' );
}

testPointerOwnership();
testTouchFallback();
testMouseFallback();

console.log( '\n' + checks + ' checks, ' + failures.length + ' failure(s)' );
if ( failures.length ) {
  console.log( failures.map( function( message ) {
 return ' - ' + message;
} ).join('\n') );
  process.exitCode = 1;
} else {
  console.log('all dragger tests passed');
}
