/**
 * Dense Linear Algebra Solver for Leontief Input-Output Systems (N ≈ 150).
 * Solves (I - M) * x = b using Gaussian elimination with scaled partial pivoting.
 */

/**
 * Solve A * x = b for x (where A is n×n flat Float64Array row-major, b is length-n array/Float64Array).
 * Returns { ok: boolean, x: Float64Array, reason?: string }.
 */
export function solveLinearSystem(AFlat, bVec, n) {
  const A = new Float64Array(AFlat);
  const x = Float64Array.from(bVec);

  // Row-scale factors for scaled partial pivoting
  const scales = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let maxRow = 0;
    const rowOffset = i * n;
    for (let j = 0; j < n; j++) {
      const v = Math.abs(A[rowOffset + j]);
      if (v > maxRow) maxRow = v;
    }
    scales[i] = maxRow > 0 ? maxRow : 1;
  }

  for (let k = 0; k < n; k++) {
    let pivotRow = k;
    let bestScore = -1;
    for (let i = k; i < n; i++) {
      const score = Math.abs(A[i * n + k]) / scales[i];
      if (score > bestScore) {
        bestScore = score;
        pivotRow = i;
      }
    }

    if (Math.abs(A[pivotRow * n + k]) < 1e-11) {
      return {
        ok: false,
        x: new Float64Array(n),
        reason: `Singular or unproductive feedback loop at column ${k}`,
      };
    }

    if (pivotRow !== k) {
      const kOff = k * n;
      const pOff = pivotRow * n;
      for (let j = k; j < n; j++) {
        const tmp = A[kOff + j];
        A[kOff + j] = A[pOff + j];
        A[pOff + j] = tmp;
      }
      const tmpB = x[k];
      x[k] = x[pivotRow];
      x[pivotRow] = tmpB;

      const tmpS = scales[k];
      scales[k] = scales[pivotRow];
      scales[pivotRow] = tmpS;
    }

    const pivot = A[k * n + k];
    const kOff = k * n;
    for (let i = k + 1; i < n; i++) {
      const iOff = i * n;
      const factor = A[iOff + k] / pivot;
      if (factor === 0) continue;
      A[iOff + k] = 0;
      for (let j = k + 1; j < n; j++) {
        A[iOff + j] -= factor * A[kOff + j];
      }
      x[i] -= factor * x[k];
    }
  }

  // Back-substitution
  const sol = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let sum = x[i];
    const iOff = i * n;
    for (let j = i + 1; j < n; j++) {
      sum -= A[iOff + j] * sol[j];
    }
    sol[i] = sum / A[iOff + i];
  }

  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(sol[i])) {
      return { ok: false, x: sol, reason: 'Non-finite solution in Leontief solver' };
    }
  }

  return { ok: true, x: sol };
}

/**
 * Solve (I - M) * x = b where M_ij >= 0 is an input-output matrix.
 * Also checks Hawkins-Simon productivity condition (all x_i >= -1e-7 when b >= 0).
 */
export function solveLeontief(MFlat, bVec, n, { transpose = false } = {}) {
  const sys = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const val = transpose ? MFlat[j * n + i] : MFlat[i * n + j];
      sys[i * n + j] = (i === j ? 1 : 0) - val;
    }
  }
  const res = solveLinearSystem(sys, bVec, n);
  if (!res.ok) return { ...res, productive: false };

  let productive = true;
  for (let i = 0; i < n; i++) {
    if (res.x[i] < -1e-5) {
      productive = false;
      break;
    }
    if (res.x[i] < 0) res.x[i] = 0;
  }

  return {
    ok: true,
    productive,
    x: res.x,
    reason: productive ? undefined : 'Feedback loop consumes more resources than it produces (unproductive economy)',
  };
}
