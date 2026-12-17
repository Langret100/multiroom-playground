// The authoritative MATHFRONT rules live in games/mathfront/engine.js so the solo page and the
// worker run identical code.
import '../../../games/mathfront/core.js';
import '../../../games/mathfront/engine.js';

export const MathfrontEngine = globalThis.MathfrontEngineLib.MathfrontEngine;
