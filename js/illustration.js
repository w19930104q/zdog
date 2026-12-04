/**
 * Illustration
 */

( function( root, factory ) {
  // module definition
  if ( typeof module == 'object' && module.exports ) {
    // CommonJS
    module.exports = factory( require('./boilerplate'), require('./anchor'),
        require('./dragger') );
  } else {
    // browser global
    var Zdog = root.Zdog;
    Zdog.Illustration = factory( Zdog, Zdog.Anchor, Zdog.Dragger );
  }
}( this, function factory( utils, Anchor, Dragger ) {

function noop() {}
var TAU = utils.TAU;

var Illustration = Anchor.subclass({
  element: undefined,
  centered: true,
  zoom: 1,
  dragRotate: false,
  resize: false,
  onPrerender: noop,
  onDragStart: noop,
  onDragMove: noop,
  onDragEnd: noop,
  onResize: noop,
});

utils.extend( Illustration.prototype, Dragger.prototype );

Illustration.prototype.create = function( options ) {
  Anchor.prototype.create.call( this, options );
  Dragger.prototype.create.call( this, options );
  this.setElement( this.element );
  this.setDragRotate( this.dragRotate );
  this.setResize( this.resize );
};

Illustration.prototype.setElement = function( element ) {
  element = this.getQueryElement( element );
  if ( !element ) {
    throw new Error( 'Zdog.Illustration element required. Set to ' + element );
  }

  var nodeName = element.nodeName.toLowerCase();
  if ( nodeName == 'canvas' ) {
    this.setCanvas( element );
  } else if ( nodeName == 'svg' ) {
    this.setSvg( element );
  }
};

Illustration.prototype.setSize = function( width, height ) {
  width = Math.round( width );
  height = Math.round( height );
  if ( this.isCanvas ) {
    this.setSizeCanvas( width, height );
  } else if ( this.isSvg ) {
    this.setSizeSvg( width, height );
  }
};

Illustration.prototype.setResize = function( resize ) {
  this.resize = resize;
  // create resize event listener
  if ( !this.resizeListener ) {
    this.resizeListener = this.onWindowResize.bind( this );
  }
  // add/remove event listener
  if ( resize ) {
    window.addEventListener( 'resize', this.resizeListener );
    this.observeElementResize();
    this.onWindowResize();
  } else {
    window.removeEventListener( 'resize', this.resizeListener );
    this.unobserveElementResize();
  }
};

Illustration.prototype.observeElementResize = function() {
  if ( typeof ResizeObserver == 'undefined' || !this.element ) {
    return;
  }
  if ( !this.resizeObserver ) {
    var illustration = this;
    this.resizeObserver = new ResizeObserver( function() {
      illustration.onElementResize();
    } );
  }
  this.resizeObserver.observe( this.element );
};

Illustration.prototype.unobserveElementResize = function() {
  if ( this.resizeObserver && this.element ) {
    this.resizeObserver.unobserve( this.element );
  }
};

Illustration.prototype.onElementResize = function() {
  var size = this.getMeasuredSize();
  var width = Math.round( size.width );
  var height = Math.round( size.height );
  // The initial observation and render-driven attribute writes can report
  // the same frame; only run the resize callback for a new measured size.
  if ( width === this._measuredWidth && height === this._measuredHeight ) {
    return;
  }
  this.onWindowResize();
};

// TODO debounce this?
Illustration.prototype.onWindowResize = function() {
  this.setMeasuredSize();
  this.onResize( this.width, this.height );
  // Resize callbacks commonly update zoom. Reapply the view frame after the
  // callback so Canvas and SVG render the same visible coordinate range.
  this.syncRendererSize();
};

Illustration.prototype.getMeasuredSize = function() {
  var isFullscreen = this.resize == 'fullscreen';
  if ( isFullscreen ) {
    return {
      width: window.innerWidth,
      height: window.innerHeight,
    };
  }
  var rect = this.element.getBoundingClientRect();
  return {
    width: rect.width,
    height: rect.height,
  };
};

Illustration.prototype.setMeasuredSize = function() {
  var size = this.getMeasuredSize();
  this.setSize( size.width, size.height );
  this._measuredWidth = this.width;
  this._measuredHeight = this.height;
};

Illustration.prototype.syncRendererSize = function() {
  if ( this.isCanvas ) {
    this.setSizeCanvas( this.width, this.height );
  } else if ( this.isSvg ) {
    this.setSizeSvg( this.width, this.height );
  }
};

// ----- render ----- //

Illustration.prototype.renderGraph = function( item ) {
  if ( this.isCanvas ) {
    this.renderGraphCanvas( item );
  } else if ( this.isSvg ) {
    this.renderGraphSvg( item );
  }
};

// combo method
Illustration.prototype.updateRenderGraph = function( item ) {
  this.updateGraph();
  this.renderGraph( item );
};

// ----- canvas ----- //

Illustration.prototype.setCanvas = function( element ) {
  this.element = element;
  this.isCanvas = true;
  // update related properties
  this.ctx = this.element.getContext('2d');
  // set initial size
  this.setSizeCanvas( element.width, element.height );
};

Illustration.prototype.setSizeCanvas = function( width, height ) {
  this.width = width;
  this.height = height;
  // up-rez for hi-DPI devices
  var pixelRatio = this.pixelRatio = this.getDevicePixelRatio();
  this.element.width = this.canvasWidth = width * pixelRatio;
  this.element.height = this.canvasHeight = height * pixelRatio;
  var needsHighPixelRatioSizing = pixelRatio > 1 && !this.resize;
  if ( needsHighPixelRatioSizing ) {
    this.element.style.width = width + 'px';
    this.element.style.height = height + 'px';
  }
};

Illustration.prototype.getDevicePixelRatio = function() {
  if ( typeof window == 'undefined' ) {
    return 1;
  }
  return window.devicePixelRatio || 1;
};

Illustration.prototype.syncCanvasPixelRatio = function() {
  var pixelRatio = this.getDevicePixelRatio();
  if ( pixelRatio !== this.pixelRatio ) {
    this.setSizeCanvas( this.width, this.height );
  }
};

Illustration.prototype.renderGraphCanvas = function( item ) {
  item = item || this;
  this.prerenderCanvas();
  Anchor.prototype.renderGraphCanvas.call( item, this.ctx );
  this.postrenderCanvas();
};

Illustration.prototype.prerenderCanvas = function() {
  this.syncCanvasPixelRatio();
  var ctx = this.ctx;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.clearRect( 0, 0, this.canvasWidth, this.canvasHeight );
  ctx.save();
  if ( this.centered ) {
    var centerX = this.width / 2 * this.pixelRatio;
    var centerY = this.height / 2 * this.pixelRatio;
    ctx.translate( centerX, centerY );
  }
  var scale = this.pixelRatio * this.zoom;
  ctx.scale( scale, scale );
  this.onPrerender( ctx );
};

Illustration.prototype.postrenderCanvas = function() {
  this.ctx.restore();
};

// ----- svg ----- //

Illustration.prototype.setSvg = function( element ) {
  this.element = element;
  this.isSvg = true;
  this.pixelRatio = 1;
  // set initial size from width & height attributes
  var width = element.getAttribute('width');
  var height = element.getAttribute('height');
  this.setSizeSvg( width, height );
};

Illustration.prototype.setSizeSvg = function( width, height ) {
  this.width = width;
  this.height = height;
  var view = this.getViewBounds();
  this.element.setAttribute( 'viewBox', view.x + ' ' + view.y + ' ' +
    view.width + ' ' + view.height );
  if ( this.resize ) {
    // remove size attributes, let size be determined by viewbox
    this.element.removeAttribute('width');
    this.element.removeAttribute('height');
  } else {
    this.element.setAttribute( 'width', width );
    this.element.setAttribute( 'height', height );
  }
};

Illustration.prototype.getViewBounds = function() {
  var viewWidth = this.width / this.zoom;
  var viewHeight = this.height / this.zoom;
  return {
    x: this.centered ? -viewWidth/2 : 0,
    y: this.centered ? -viewHeight/2 : 0,
    width: viewWidth,
    height: viewHeight,
  };
};

Illustration.prototype.renderGraphSvg = function( item ) {
  item = item || this;
  // Keep the exported viewBox aligned with the current zoom and measured
  // frame. Zoom may be updated by onResize between explicit setSize calls.
  this.setSizeSvg( this.width, this.height );
  empty( this.element );
  this.onPrerender( this.element );
  Anchor.prototype.renderGraphSvg.call( item, this.element );
};

function empty( element ) {
  while ( element.firstChild ) {
    element.removeChild( element.firstChild );
  }
}

// ----- drag ----- //

Illustration.prototype.setDragRotate = function( item ) {
  if ( !item ) {
    return;
  } else if ( item === true ) {
    /* eslint consistent-this: "off" */
    item = this;
  }
  this.dragRotate = item;

  this.bindDrag( this.element );
};

Illustration.prototype.dragStart = function( /* event, pointer */) {
  this.dragStartRX = this.dragRotate.rotate.x;
  this.dragStartRY = this.dragRotate.rotate.y;
  Dragger.prototype.dragStart.apply( this, arguments );
};

Illustration.prototype.dragMove = function( event, pointer ) {
  var moveX = pointer.pageX - this.dragStartX;
  var moveY = pointer.pageY - this.dragStartY;
  var displaySize = this.getDragDisplaySize();
  var moveRY = moveX/displaySize * TAU;
  var moveRX = moveY/displaySize * TAU;
  this.dragRotate.rotate.x = this.dragStartRX - moveRX;
  this.dragRotate.rotate.y = this.dragStartRY - moveRY;
  Dragger.prototype.dragMove.apply( this, arguments );
};

Illustration.prototype.getDragDisplaySize = function() {
  var rect = null;
  if ( this.element && typeof this.element.getBoundingClientRect == 'function' ) {
    rect = this.element.getBoundingClientRect();
  }
  var width = rect && rect.width > 0 ? Math.round( rect.width ) : this.width;
  var height = rect && rect.height > 0 ? Math.round( rect.height ) : this.height;
  return Math.min( width, height );
};

return Illustration;

} ) );
