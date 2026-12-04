/**
 * Dragger
 */

( function( root, factory ) {
  // module definition
  if ( typeof module == 'object' && module.exports ) {
    // CommonJS
    module.exports = factory();
  } else {
    // browser global
    root.Zdog.Dragger = factory();
  }
}( this, function factory() {

// Drags are owned by the first active pointer. Pointer capture keeps moves
// and the final release tied to the drag surface even when the pointer passes
// over an overlapping control or leaves the model bounds.

// check for browser window #85
var hasWindow = typeof window != 'undefined';

// event support, default to mouse events
var eventMode = 'mouse';
var downEvent = 'mousedown';
var moveEvent = 'mousemove';
var upEvent = 'mouseup';
var cancelEvent = '';
if ( hasWindow ) {
  if ( window.PointerEvent ) {
    // PointerEvent, Chrome and modern mobile browsers
    eventMode = 'pointer';
    downEvent = 'pointerdown';
    moveEvent = 'pointermove';
    upEvent = 'pointerup';
    cancelEvent = 'pointercancel';
  } else if ( 'ontouchstart' in window ) {
    // Touch Events, iOS Safari and older touch browsers
    eventMode = 'touch';
    downEvent = 'touchstart';
    moveEvent = 'touchmove';
    upEvent = 'touchend';
    cancelEvent = 'touchcancel';
  }
}

function noop() {}

function getPointerPageX( pointer ) {
  if ( !pointer ) {
    return 0;
  }
  if ( typeof pointer.pageX == 'number' ) {
    return pointer.pageX;
  }
  if ( typeof pointer.clientX == 'number' ) {
    return pointer.clientX + ( hasWindow && window.pageXOffset ? window.pageXOffset : 0 );
  }
  return 0;
}

function getPointerPageY( pointer ) {
  if ( !pointer ) {
    return 0;
  }
  if ( typeof pointer.pageY == 'number' ) {
    return pointer.pageY;
  }
  if ( typeof pointer.clientY == 'number' ) {
    return pointer.clientY + ( hasWindow && window.pageYOffset ? window.pageYOffset : 0 );
  }
  return 0;
}

var INTERACTIVE_TAGS = {
  button: true,
  a: true,
  input: true,
  select: true,
  textarea: true,
  summary: true,
  label: true,
};

var INTERACTIVE_ROLES = {
  button: true,
  slider: true,
  spinbutton: true,
};

function hasAttributeValue( node, name, value ) {
  if ( !node.getAttribute ) {
    return false;
  }
  var actual = node.getAttribute( name );
  return value ? actual === value : !!actual;
}

function isInteractiveNode( node ) {
  var tag = node.tagName ? node.tagName.toLowerCase() : '';
  var role = node.getAttribute ? node.getAttribute('role') : null;
  return !!( INTERACTIVE_TAGS[ tag ] || INTERACTIVE_ROLES[ role ] ||
      hasAttributeValue( node, 'contenteditable', 'true' ) ||
      ( node.hasAttribute && node.hasAttribute('data-zdog-drag-ignore') ) );
}

function isInteractiveTarget( target ) {
  var node = target;
  while ( node && node.nodeType === 1 ) {
    if ( isInteractiveNode( node ) ) {
      return true;
    }
    node = node.parentNode;
  }
  return false;
}

function Dragger( options ) {
  this.create( options || {} );
}

Dragger.prototype.create = function( options ) {
  this.onDragStart = options.onDragStart || noop;
  this.onDragMove = options.onDragMove || noop;
  this.onDragEnd = options.onDragEnd || noop;

  this.dragElement = null;
  this.dragActive = false;
  this.pointerId = null;
  this.touchIdentifier = null;
  this.dragStartX = 0;
  this.dragStartY = 0;

  this.bindDrag( options.startElement );
};

Dragger.prototype.bindDrag = function( element ) {
  element = this.getQueryElement( element );
  if ( !element ) {
    return;
  }
  this.dragElement = element;
  // disable browser gestures #53
  if ( element.style ) {
    element.style.touchAction = 'none';
  }
  element.addEventListener( downEvent, this );

  // A transparent hint or another non-interactive overlay can be a sibling
  // of the bound element while still covering its hit area. Listen in capture
  // phase on the owner document so the first press is claimed by this surface.
  if ( element.ownerDocument && element.ownerDocument.addEventListener ) {
    var _this = this;
    this.delegatedDownListener = {
      handleEvent: function( event ) {
        _this.onDelegatedDown( event );
      },
    };
    element.ownerDocument.addEventListener( downEvent, this.delegatedDownListener, true );
  }
};

Dragger.prototype.getQueryElement = function( element ) {
  if ( typeof element == 'string' ) {
    // with string, query selector
    element = document.querySelector( element );
  }
  return element;
};

Dragger.prototype.destroy = function() {
  if ( this.dragActive ) {
    this.dragEnd();
  }
  if ( this.dragElement ) {
    this.dragElement.removeEventListener( downEvent, this );
    if ( this.delegatedDownListener && this.dragElement.ownerDocument ) {
      this.dragElement.ownerDocument.removeEventListener(
          downEvent, this.delegatedDownListener, true
      );
    }
  }
};

Dragger.prototype.handleEvent = function( event ) {
  var method = this[ 'on' + event.type ];
  if ( method ) {
    method.call( this, event );
  }
};

Dragger.prototype.isTargetInsideSurface = function( target, element ) {
  return !!target && ( target === element ||
      !!( element.contains && element.contains( target ) ) );
};

Dragger.prototype.isPointInRect = function( pointer, rect ) {
  var x = typeof pointer.clientX == 'number' ?
    pointer.clientX : getPointerPageX( pointer );
  var y = typeof pointer.clientY == 'number' ?
    pointer.clientY : getPointerPageY( pointer );
  return x >= rect.left && x <= rect.right &&
      y >= rect.top && y <= rect.bottom;
};

Dragger.prototype.isDragSurfaceEvent = function( event, pointer ) {
  var element = this.dragElement;
  if ( !element || !event ) {
    return false;
  }
  var target = event.target;
  if ( this.isTargetInsideSurface( target, element ) ) {
    return true;
  }
  if ( isInteractiveTarget( target ) || !element.getBoundingClientRect ) {
    return false;
  }
  var rect = element.getBoundingClientRect();
  pointer = pointer || event;
  return this.isPointInRect( pointer, rect );
};

Dragger.prototype.onmousedown = function( event ) {
  this.claimAndStart( event, event );
};

Dragger.prototype.onpointerdown = function( event ) {
  // The same event can reach the document capture listener and the element
  // bubble listener. Only the first listener for this Dragger starts a drag.
  this.claimAndStart( event, event );
};

Dragger.prototype.ontouchstart = function( event ) {
  var pointer = event.changedTouches && event.changedTouches[0];
  if ( !pointer ) {
    return;
  }
  this.claimAndStart( event, pointer );
};

Dragger.prototype.claimAndStart = function( event, pointer ) {
  if ( event.__zdogDragEventHandled ) {
    return;
  }
  event.__zdogDragEventHandled = true;
  this.dragStart( event, pointer );
};

Dragger.prototype.onDelegatedDown = function( event ) {
  if ( event.__zdogDragEventHandled ) {
    return;
  }
  var pointer = event;
  if ( eventMode === 'touch' ) {
    pointer = event.changedTouches && event.changedTouches[0];
  }
  if ( !pointer || !this.isDragSurfaceEvent( event, pointer ) ) {
    return;
  }
  this.claimAndStart( event, pointer );
};

Dragger.prototype.capturePointer = function( event ) {
  if ( eventMode !== 'pointer' || !event ||
      typeof event.pointerId !== 'number' ||
      !this.dragElement ||
      typeof this.dragElement.setPointerCapture != 'function' ) {
    return;
  }
  try {
    this.dragElement.setPointerCapture( event.pointerId );
  } catch ( error ) {
    // Pointer capture is an enhancement; window listeners still track the drag.
  }
};

Dragger.prototype.releasePointer = function() {
  if ( eventMode !== 'pointer' ||
      typeof this.pointerId !== 'number' ||
      !this.dragElement ||
      typeof this.dragElement.releasePointerCapture != 'function' ) {
    return;
  }
  try {
    if ( typeof this.dragElement.hasPointerCapture == 'function' &&
        !this.dragElement.hasPointerCapture( this.pointerId ) ) {
      return;
    }
    this.dragElement.releasePointerCapture( this.pointerId );
  } catch ( error ) {
    // The browser releases capture automatically after pointerup/cancel.
  }
};

Dragger.prototype.dragStart = function( event, pointer ) {
  this.preventDragEventDefault( event );
  pointer = pointer || event;
  this.dragActive = true;
  this.pointerId = event && typeof event.pointerId === 'number' ?
    event.pointerId : null;
  this.touchIdentifier = eventMode === 'touch' && pointer ?
    pointer.identifier : null;
  this.dragStartX = getPointerPageX( pointer );
  this.dragStartY = getPointerPageY( pointer );
  this.capturePointer( event );
  if ( hasWindow ) {
    window.addEventListener( moveEvent, this );
    window.addEventListener( upEvent, this );
    if ( cancelEvent ) {
      window.addEventListener( cancelEvent, this );
    }
  }
  this.onDragStart( pointer );
};

Dragger.prototype.preventDragEventDefault = function( event ) {
  if ( !event || typeof event.preventDefault != 'function' ||
      event.cancelable === false ) {
    return;
  }
  // Canceling a mouse or pen pointer event can suppress the compatibility
  // mouse events that existing page callbacks listen for. Pointer capture and
  // touch-action handle ownership/gestures without that side effect.
  if ( eventMode === 'pointer' && event.pointerType !== 'touch' ) {
    return;
  }
  event.preventDefault();
};

Dragger.prototype.getActiveTouch = function( event ) {
  var touches = event && event.changedTouches;
  if ( !touches || !touches.length ) {
    return null;
  }
  if ( this.touchIdentifier === null ) {
    return touches[0];
  }
  for ( var i = 0; i < touches.length; i++ ) {
    if ( touches[i].identifier === this.touchIdentifier ) {
      return touches[i];
    }
  }
  return null;
};

Dragger.prototype.isActivePointerEvent = function( event ) {
  if ( !this.dragActive ) {
    return false;
  }
  if ( eventMode === 'pointer' && event &&
      event.pointerId !== this.pointerId ) {
    return false;
  }
  return true;
};

Dragger.prototype.ontouchmove = function( event ) {
  // HACK, moved touch may not be first; match the touch that started the drag.
  var pointer = this.getActiveTouch( event );
  if ( pointer ) {
    this.dragMove( event, pointer );
  }
};

Dragger.prototype.onmousemove =
Dragger.prototype.onpointermove = function( event ) {
  if ( this.isActivePointerEvent( event ) ) {
    this.dragMove( event, event );
  }
};

Dragger.prototype.dragMove = function( event, pointer ) {
  this.preventDragEventDefault( event );
  pointer = pointer || event;
  var moveX = getPointerPageX( pointer ) - this.dragStartX;
  var moveY = getPointerPageY( pointer ) - this.dragStartY;
  this.onDragMove( pointer, moveX, moveY );
};

Dragger.prototype.ontouchend =
Dragger.prototype.ontouchcancel = function( event ) {
  if ( this.touchIdentifier !== null ) {
    var endedTouch = this.getActiveTouch( event );
    if ( !endedTouch ) {
      return;
    }
  }
  this.dragEnd( event );
};

Dragger.prototype.onpointerup = function( event ) {
  if ( this.isActivePointerEvent( event ) ) {
    this.dragEnd( event );
  }
};

Dragger.prototype.onpointercancel = function( event ) {
  if ( this.isActivePointerEvent( event ) ) {
    this.dragEnd( event );
  }
};

Dragger.prototype.onmouseup = function( event ) {
  this.dragEnd( event );
};

Dragger.prototype.dragEnd = function() {
  if ( !this.dragActive ) {
    return;
  }
  if ( hasWindow ) {
    window.removeEventListener( moveEvent, this );
    window.removeEventListener( upEvent, this );
    if ( cancelEvent ) {
      window.removeEventListener( cancelEvent, this );
    }
  }
  this.releasePointer();
  this.dragActive = false;
  this.pointerId = null;
  this.touchIdentifier = null;
  this.onDragEnd();
};

return Dragger;

} ) );
