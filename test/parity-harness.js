/* eslint-env node */
/**
 * Zero-dependency offscreen harness for Zdog Canvas/SVG parity tests.
 *
 * The Canvas side is a recording 2D context: it captures the exact path
 * calls and style snapshots made by CanvasRenderer. The SVG side uses a
 * minimal DOM element tree that can be serialized and whose `d` attributes
 * are parsed back into comparable path primitives.
 */

function round3( value ) {
  var rounded = Math.round( Number( value ) * 1000 ) / 1000;
  return Object.is( rounded, -0 ) ? 0 : rounded;
}

// ----- minimal SVG DOM ----- //

function MockSvgElement( tagName ) {
  this.nodeName = tagName;
  this.tagName = tagName;
  this.attributes = {};
  this.children = [];
}

MockSvgElement.prototype.setAttribute = function( name, value ) {
  this.attributes[ name ] = String( value );
};

MockSvgElement.prototype.getAttribute = function( name ) {
  return this.attributes[ name ];
};

MockSvgElement.prototype.appendChild = function( child ) {
  this.children.push( child );
  return child;
};

MockSvgElement.prototype.removeChild = function( child ) {
  var index = this.children.indexOf( child );
  if ( index !== -1 ) {
    this.children.splice( index, 1 );
  }
  return child;
};

Object.defineProperty( MockSvgElement.prototype, 'firstChild', {
  get: function() {
    return this.children[0] || null;
  },
} );

function installMockDocument() {
  global.document = {
    createElementNS: function( namespaceURI, tagName ) {
      return new MockSvgElement( tagName );
    },
  };
}

function escapeXml( value ) {
  return String( value )
    .replace( /&/g, '&amp;' )
    .replace( /</g, '&lt;' )
    .replace( />/g, '&gt;' )
    .replace( /"/g, '&quot;' );
}

function serializeElement( element ) {
  var attributeText = Object.keys( element.attributes ).map( function( name ) {
    return ' ' + name + '="' + escapeXml( element.attributes[ name ] ) + '"';
  } )
    .join('');
  if ( !element.children.length ) {
    return '<' + element.tagName + attributeText + '/>';
  }
  var childText = element.children.map( serializeElement ).join('');
  return '<' + element.tagName + attributeText + '>' + childText +
    '</' + element.tagName + '>';
}

function serializeChildren( children ) {
  return children.map( serializeElement ).join('');
}

function createMockSvgRoot() {
  return new MockSvgElement('svg');
}

// ----- recording Canvas context ----- //

function createTraceContext() {
  var ctx = {
    paths: [],
    lineCap: 'round',
    lineJoin: 'round',
    strokeStyle: '#000000',
    fillStyle: '#000000',
    lineWidth: 1,
    _currentPath: null,
  };

  ctx.beginPath = function() {
    var path = {
      commands: [],
      strokes: [],
      fills: [],
    };
    ctx._currentPath = path;
    ctx.paths.push( path );
  };

  ctx.moveTo = function( x, y ) {
    ctx._currentPath.commands.push([ 'M', round3( x ), round3( y ) ]);
  };

  ctx.lineTo = function( x, y ) {
    ctx._currentPath.commands.push([ 'L', round3( x ), round3( y ) ]);
  };

  ctx.bezierCurveTo = function() {
    var args = arguments;
    ctx._currentPath.commands.push([
      'C', round3( args[0] ), round3( args[1] ),
      round3( args[2] ), round3( args[3] ),
      round3( args[4] ), round3( args[5] ),
    ]);
  };

  ctx.closePath = function() {
    ctx._currentPath.commands.push([ 'Z' ]);
  };

  ctx.arc = function( x, y, radius ) {
    ctx._currentPath.commands.push([
      'ARC', round3( x ), round3( y ), round3( radius ),
    ]);
  };

  ctx.stroke = function() {
    ctx._currentPath.strokes.push({
      color: ctx.strokeStyle,
      lineWidth: Number( ctx.lineWidth ),
      lineCap: ctx.lineCap,
      lineJoin: ctx.lineJoin,
    });
  };

  ctx.fill = function() {
    ctx._currentPath.fills.push({
      color: ctx.fillStyle,
    });
  };

  // Illustration state calls are harmless in the structural trace.
  ctx.clearRect = function() {};
  ctx.save = function() {};
  ctx.restore = function() {};
  ctx.translate = function() {};
  ctx.scale = function() {};

  return ctx;
}

// ----- path normalization and bounds ----- //

function parseSvgPath( pathValue ) {
  if ( !pathValue ) {
    return [];
  }
  var tokens = pathValue.match( /[MLCZ]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g ) || [];
  var commands = [];
  var index = 0;
  var command = null;

  function nextNumber() {
    return round3( Number( tokens[ index++ ] ) );
  }

  while ( index < tokens.length ) {
    var token = tokens[ index ];
    if ( ( /[MLCZ]/ ).test( token ) ) {
      command = token;
      index += 1;
    }
    if ( command === 'M' ) {
      commands.push([ 'M', nextNumber(), nextNumber() ]);
      command = 'L';
    } else if ( command === 'L' ) {
      commands.push([ 'L', nextNumber(), nextNumber() ]);
    } else if ( command === 'C' ) {
      commands.push([
        'C', nextNumber(), nextNumber(),
        nextNumber(), nextNumber(),
        nextNumber(), nextNumber(),
      ]);
    } else if ( command === 'Z' ) {
      commands.push([ 'Z' ]);
      command = null;
    } else {
      break;
    }
  }

  return commands;
}

function cubicPoint( p0, p1, p2, p3, alpha ) {
  var beta = 1 - alpha;
  var w0 = beta * beta * beta;
  var w1 = 3 * beta * beta * alpha;
  var w2 = 3 * beta * alpha * alpha;
  var w3 = alpha * alpha * alpha;
  return [
    w0 * p0[0] + w1 * p1[0] + w2 * p2[0] + w3 * p3[0],
    w0 * p0[1] + w1 * p1[1] + w2 * p2[1] + w3 * p3[1],
  ];
}

function boundsFromCommands( commands ) {
  var bounds = {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };
  var current = null;
  var start = null;

  function includePoint( point ) {
    var x = Number( point[0] );
    var y = Number( point[1] );
    bounds.minX = Math.min( bounds.minX, x );
    bounds.minY = Math.min( bounds.minY, y );
    bounds.maxX = Math.max( bounds.maxX, x );
    bounds.maxY = Math.max( bounds.maxY, y );
  }

  commands.forEach( function( command ) {
    var method = command[0];
    if ( method === 'M' ) {
      current = [ command[1], command[2] ];
      start = current;
      includePoint( current );
    } else if ( method === 'L' ) {
      current = [ command[1], command[2] ];
      includePoint( current );
    } else if ( method === 'C' ) {
      var p0 = current || [ 0, 0 ];
      var p1 = [ command[1], command[2] ];
      var p2 = [ command[3], command[4] ];
      var p3 = [ command[5], command[6] ];
      for ( var step = 1; step <= 24; step += 1 ) {
        includePoint( cubicPoint( p0, p1, p2, p3, step/24 ) );
      }
      current = p3;
    } else if ( method === 'Z' && start ) {
      includePoint( start );
      current = start;
    } else if ( method === 'ARC' ) {
      var centerX = command[1];
      var centerY = command[2];
      var radius = command[3];
      includePoint([ centerX - radius, centerY - radius ]);
      includePoint([ centerX + radius, centerY + radius ]);
    }
  } );

  if ( !isFinite( bounds.minX ) ) {
    return null;
  }
  return {
    minX: round3( bounds.minX ),
    minY: round3( bounds.minY ),
    maxX: round3( bounds.maxX ),
    maxY: round3( bounds.maxY ),
  };
}

function expandBounds( bounds, padding ) {
  if ( !bounds ) {
    return null;
  }
  var pad = Number( padding ) || 0;
  return {
    minX: round3( bounds.minX - pad ),
    minY: round3( bounds.minY - pad ),
    maxX: round3( bounds.maxX + pad ),
    maxY: round3( bounds.maxY + pad ),
  };
}

function unionBounds( boundsList ) {
  var union = {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };
  boundsList.forEach( function( bounds ) {
    if ( !bounds ) {
      return;
    }
    union.minX = Math.min( union.minX, bounds.minX );
    union.minY = Math.min( union.minY, bounds.minY );
    union.maxX = Math.max( union.maxX, bounds.maxX );
    union.maxY = Math.max( union.maxY, bounds.maxY );
  } );
  if ( !isFinite( union.minX ) ) {
    return null;
  }
  return {
    minX: round3( union.minX ),
    minY: round3( union.minY ),
    maxX: round3( union.maxX ),
    maxY: round3( union.maxY ),
  };
}

// ----- graph reflection ----- //

function collectItems( item, list ) {
  list.push( item );
  item.children.forEach( function( child ) {
    collectItems( child, list );
  } );
  return list;
}

function sourceCommandsForItem( item ) {
  var commandSource = item.pathCommands;
  if ( item.edgePathCommands && !item.fill ) {
    commandSource = item.edgePathCommands;
  }
  if ( !commandSource || !commandSource.length ) {
    return null;
  }
  var commands = commandSource.map( function( command ) {
    if ( command.method === 'move' || command.method === 'line' ) {
      var point = command.renderPoints[0];
      var commandCode = command.method === 'move' ? 'M' : 'L';
      return [ commandCode, round3( point.x ), round3( point.y ) ];
    }
    if ( command.method === 'bezier' ) {
      var cp0 = command.renderPoints[0];
      var cp1 = command.renderPoints[1];
      var end = command.renderPoints[2];
      return [
        'C', round3( cp0.x ), round3( cp0.y ),
        round3( cp1.x ), round3( cp1.y ),
        round3( end.x ), round3( end.y ),
      ];
    }
    if ( command.method === 'arc' ) {
      var control0 = command.controlPoints[0];
      var control1 = command.controlPoints[1];
      var arcEnd = command.endRenderPoint;
      return [
        'C', round3( control0.x ), round3( control0.y ),
        round3( control1.x ), round3( control1.y ),
        round3( arcEnd.x ), round3( arcEnd.y ),
      ];
    }
    return null;
  } ).filter( Boolean );

  var isTwoPointLine = commandSource.length === 2 &&
    commandSource[1].method === 'line';
  if ( !isTwoPointLine && item.closed === true ) {
    commands.push([ 'Z' ]);
  }
  return commands;
}

function createLabelMatcher( scene ) {
  var signatures = {};
  collectItems( scene.root, [] ).forEach( function( item ) {
    if ( !item.testLabel ) {
      return;
    }
    var commands = sourceCommandsForItem( item );
    if ( commands ) {
      signatures[ JSON.stringify( commands ) ] = item.testLabel;
    }
  } );
  return function( commands ) {
    return signatures[ JSON.stringify( commands ) ] || null;
  };
}

function getSvgRecords( svgRoot ) {
  return svgRoot.children.map( function( element, index ) {
    var commands = parseSvgPath( element.attributes.d );
    var strokeWidth = element.attributes['stroke-width'] === undefined ?
      null : Number( element.attributes['stroke-width'] );
    var stroke = element.attributes.stroke || null;
    var fillAttribute = element.attributes.fill;
    var fill = null;
    if ( fillAttribute !== undefined && fillAttribute !== 'none' ) {
      fill = fillAttribute;
    }
    var centerBounds = boundsFromCommands( commands );
    var cap = element.attributes['stroke-linecap'] ||
      ( stroke ? 'butt' : null );
    var join = element.attributes['stroke-linejoin'] ||
      ( stroke ? 'miter' : null );
    var inkBounds = expandBounds( centerBounds, strokeWidth ? strokeWidth/2 : 0 );
    return {
      index: index,
      label: element.testLabel || null,
      tagName: element.tagName,
      commands: commands,
      stroke: stroke,
      strokeWidth: strokeWidth,
      lineCap: cap,
      lineJoin: join,
      fill: fill,
      hasFillAttribute: fillAttribute !== undefined,
      centerBounds: centerBounds,
      inkBounds: inkBounds,
    };
  } );
}

function getCanvasRecords( ctx, labelMatcher ) {
  return ctx.paths.map( function( path, index ) {
    var strokeEvent = path.strokes[0] || null;
    var fillEvent = path.fills[0] || null;
    var centerBounds = boundsFromCommands( path.commands );
    var strokeWidth = strokeEvent ? strokeEvent.lineWidth : 0;
    var hasArcDot = path.commands.some( function( command ) {
      return command[0] === 'ARC';
    } );
    var inkPadding = strokeWidth/2;
    if ( hasArcDot && fillEvent ) {
      path.commands.forEach( function( command ) {
        if ( command[0] === 'ARC' ) {
          inkPadding = Math.max( inkPadding, command[3] );
        }
      } );
    }
    return {
      index: index,
      label: labelMatcher( path.commands ),
      commands: path.commands,
      stroke: strokeEvent ? strokeEvent.color : null,
      strokeWidth: strokeEvent ? strokeEvent.lineWidth : null,
      lineCap: strokeEvent ? strokeEvent.lineCap : null,
      lineJoin: strokeEvent ? strokeEvent.lineJoin : null,
      fill: fillEvent ? fillEvent.color : null,
      centerBounds: centerBounds,
      inkBounds: expandBounds( centerBounds, inkPadding ),
    };
  } );
}

module.exports = {
  round3: round3,
  installMockDocument: installMockDocument,
  createMockSvgRoot: createMockSvgRoot,
  serializeElement: serializeElement,
  serializeChildren: serializeChildren,
  createTraceContext: createTraceContext,
  parseSvgPath: parseSvgPath,
  boundsFromCommands: boundsFromCommands,
  expandBounds: expandBounds,
  unionBounds: unionBounds,
  collectItems: collectItems,
  sourceCommandsForItem: sourceCommandsForItem,
  createLabelMatcher: createLabelMatcher,
  getSvgRecords: getSvgRecords,
  getCanvasRecords: getCanvasRecords,
};
