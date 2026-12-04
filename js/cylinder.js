/**
 * Cylinder composite shape
 */

( function( root, factory ) {
  // module definition
  if ( typeof module == 'object' && module.exports ) {
    // CommonJS
    module.exports = factory( require('./boilerplate'),
        require('./path-command'), require('./shape'), require('./group'),
        require('./ellipse') );
  } else {
    // browser global
    var Zdog = root.Zdog;
    Zdog.Cylinder = factory( Zdog, Zdog.PathCommand, Zdog.Shape,
        Zdog.Group, Zdog.Ellipse );
  }
}( this, function factory( utils, PathCommand, Shape, Group, Ellipse ) {

function noop() {}

// ----- CylinderGroup ----- //

var CylinderGroup = Group.subclass({
  color: '#333',
  updateSort: true,
  stroke: 1,
  fill: false,
});

CylinderGroup.prototype.create = function() {
  Group.prototype.create.apply( this, arguments );
  this.pathCommands = [
    new PathCommand( 'move', [ {} ] ),
    new PathCommand( 'line', [ {} ] ),
  ];
  // Two independent tangent edges used for stroke-only / hollow cylinders.
  this.edgePathCommands = [
    new PathCommand( 'move', [ {} ] ),
    new PathCommand( 'line', [ {} ] ),
    new PathCommand( 'move', [ {} ] ),
    new PathCommand( 'line', [ {} ] ),
  ];
};

CylinderGroup.prototype.render = function( ctx, renderer ) {
  this.renderCylinderSurface( ctx, renderer );
  Group.prototype.render.apply( this, arguments );
};

CylinderGroup.prototype.renderCylinderSurface = function( ctx, renderer ) {
  if ( !this.visible ) {
    return;
  }
  // render cylinder surface
  var elem = this.getRenderElement( ctx, renderer );
  var frontBase = this.frontBase;
  var rearBase = this.rearBase;
  var isHollow = !this.fill;
  var pathCommands,
          strokeWidth,
          lineCap;

  if ( isHollow ) {
    strokeWidth = frontBase.getLineWidth();
    if ( !strokeWidth ) {
      return;
    }
    pathCommands = this.edgePathCommands;
    this.updateEdgePathPoints();
    lineCap = 'round';
  } else {
    var scale = frontBase.renderNormal.magnitude();
    strokeWidth = frontBase.diameter * scale + frontBase.getLineWidth();
    pathCommands = this.pathCommands;
    // set path command render points
    this.pathCommands[0].renderPoints[0].set( frontBase.renderOrigin );
    this.pathCommands[1].renderPoints[0].set( rearBase.renderOrigin );
    lineCap = 'butt'; // nice rectangular surface
  }

  if ( renderer.isCanvas ) {
    ctx.lineCap = lineCap;
  } else if ( renderer.isSvg ) {
    elem.setAttribute( 'stroke-linecap', lineCap );
    elem.setAttribute( 'stroke-linejoin', 'round' );
  }
  renderer.renderPath( ctx, elem, pathCommands );
  renderer.stroke( ctx, elem, true, this.color, strokeWidth );
  renderer.end( ctx, elem );

  if ( renderer.isCanvas ) {
    ctx.lineCap = 'round'; // reset
  }
};

CylinderGroup.prototype.updateEdgePathPoints = function() {
  var front = this.frontBase.renderOrigin;
  var rear = this.rearBase.renderOrigin;
  var deltaX = rear.x - front.x;
  var deltaY = rear.y - front.y;
  var axisLength = Math.sqrt( deltaX * deltaX + deltaY * deltaY );
  var scale = this.frontBase.renderNormal.magnitude();
  var radius = this.frontBase.diameter * scale/2;
  var offsetX = 0;
  var offsetY = 0;

  if ( axisLength > 0.000001 ) {
    // Screen-space perpendicular to the projected cylinder axis.
    offsetX = -deltaY/axisLength * radius;
    offsetY = deltaX/axisLength * radius;
  }

  var commands = this.edgePathCommands;
  commands[0].renderPoints[0].set({
    x: front.x + offsetX,
    y: front.y + offsetY,
  });
  commands[1].renderPoints[0].set({
    x: rear.x + offsetX,
    y: rear.y + offsetY,
  });
  commands[2].renderPoints[0].set({
    x: front.x - offsetX,
    y: front.y - offsetY,
  });
  commands[3].renderPoints[0].set({
    x: rear.x - offsetX,
    y: rear.y - offsetY,
  });
};

var svgURI = 'http://www.w3.org/2000/svg';

CylinderGroup.prototype.getRenderElement = function( ctx, renderer ) {
  if ( !renderer.isSvg ) {
    return;
  }
  if ( !this.svgElement ) {
    // create svgElement
    this.svgElement = document.createElementNS( svgURI, 'path' );
    this.svgElement.setAttribute( 'stroke-linejoin', 'round' );
  }
  return this.svgElement;
};

// prevent double-creation in parent.copyGraph()
// only create in Cylinder.create()
CylinderGroup.prototype.copyGraph = noop;

// ----- CylinderEllipse ----- //

var CylinderEllipse = Ellipse.subclass();

CylinderEllipse.prototype.copyGraph = noop;

// ----- Cylinder ----- //

var Cylinder = Shape.subclass({
  diameter: 1,
  length: 1,
  frontFace: undefined,
  fill: true,
});

var TAU = utils.TAU;

Cylinder.prototype.create = function( /* options */) {
  // call super
  Shape.prototype.create.apply( this, arguments );
  // composite shape, create child shapes
  // CylinderGroup to render cylinder surface then bases
  this.group = new CylinderGroup({
    addTo: this,
    color: this.color,
    stroke: this.stroke,
    fill: this.fill,
    visible: this.visible,
  });
  var baseZ = this.length / 2;
  var baseColor = this.backface || true;
  // front outside base
  this.frontBase = this.group.frontBase = new Ellipse({
    addTo: this.group,
    diameter: this.diameter,
    translate: { z: baseZ },
    rotate: { y: TAU/2 },
    color: this.color,
    stroke: this.stroke,
    fill: this.fill,
    backface: this.frontFace || baseColor,
    visible: this.visible,
  });
  // back outside base
  this.rearBase = this.group.rearBase = this.frontBase.copy({
    translate: { z: -baseZ },
    rotate: { y: 0 },
    backface: baseColor,
  });
};

// Cylinder shape does not render anything
Cylinder.prototype.render = function() {};

// ----- set child properties ----- //

var childProperties = [ 'stroke', 'fill', 'color', 'visible' ];
childProperties.forEach( function( property ) {
  // use proxy property for custom getter & setter
  var _prop = '_' + property;
  Object.defineProperty( Cylinder.prototype, property, {
    get: function() {
      return this[ _prop ];
    },
    set: function( value ) {
      this[ _prop ] = value;
      // set property on children
      if ( this.frontBase ) {
        this.frontBase[ property ] = value;
        this.rearBase[ property ] = value;
        this.group[ property ] = value;
      }
    },
  } );
} );

Object.defineProperty( Cylinder.prototype, 'backface', {
  get: function() {
    return this._backface;
  },
  set: function( value ) {
    this._backface = value;
    if ( this.frontBase ) {
      this.rearBase.backface = value;
      // An explicit frontFace remains the front base's backface color/cull.
      this.frontBase.backface = this._frontFace || value;
    }
  },
} );

Object.defineProperty( Cylinder.prototype, 'frontFace', {
  get: function() {
    return this._frontFace;
  },
  set: function( value ) {
    this._frontFace = value;
    if ( this.frontBase ) {
      this.frontBase.backface = value || this._backface;
    }
  },
} );

// backface and frontFace use dedicated setters because they map differently
// onto the front and rear cylinder bases.

return Cylinder;

} ) );
