/**
 * @module Matrix
 * @description Operações matriciais com Float64Array por linha.
 * Xavier/Glorot initialization, todas ops retornam nova instância (imutável).
 */

export class Matrix {
  /**
   * @param {number} rows
   * @param {number} cols
   */
  constructor(rows, cols) {
    this.rows = rows;
    this.cols = cols;
    /** @type {Float64Array[]} */
    this.data = Array.from({ length: rows }, () => new Float64Array(cols));
  }

  /** Xavier/Glorot uniform initialization */
  randomize() {
    const limit = Math.sqrt(6 / (this.rows + this.cols));
    for (let r = 0; r < this.rows; r++)
      for (let c = 0; c < this.cols; c++)
        this.data[r][c] = (Math.random() * 2 - 1) * limit;
    return this;
  }

  /** In-place element-wise map */
  map(fn) {
    for (let r = 0; r < this.rows; r++)
      for (let c = 0; c < this.cols; c++)
        this.data[r][c] = fn(this.data[r][c], r, c);
    return this;
  }

  /** @returns {number[][]} plain JS array (for serialization) */
  toArray() {
    return Array.from(this.data, row => Array.from(row));
  }

  // ── Static factory ──────────────────────────────────────────

  /** @param {number[]} arr → column vector */
  static fromArray(arr) {
    const m = new Matrix(arr.length, 1);
    for (let i = 0; i < arr.length; i++) m.data[i][0] = arr[i];
    return m;
  }

  /** @param {number[][]} data → restore from serialized toArray() */
  static fromData(data) {
    const m = new Matrix(data.length, data[0].length);
    for (let r = 0; r < data.length; r++)
      m.data[r].set(data[r]);
    return m;
  }

  // ── Static ops (all return new Matrix) ──────────────────────

  static map(A, fn) {
    const m = new Matrix(A.rows, A.cols);
    for (let r = 0; r < A.rows; r++)
      for (let c = 0; c < A.cols; c++)
        m.data[r][c] = fn(A.data[r][c], r, c);
    return m;
  }

  /** Matrix multiplication — throws on dimension mismatch */
  static multiply(A, B) {
    if (A.cols !== B.rows)
      throw new RangeError(`Matrix.multiply: (${A.rows}x${A.cols}) · (${B.rows}x${B.cols})`);
    const m = new Matrix(A.rows, B.cols);
    for (let i = 0; i < A.rows; i++)
      for (let k = 0; k < A.cols; k++) {
        const aik = A.data[i][k];
        if (aik === 0) continue; // sparsity shortcut
        for (let j = 0; j < B.cols; j++)
          m.data[i][j] += aik * B.data[k][j];
      }
    return m;
  }

  static add(A, B) {
    const m = new Matrix(A.rows, A.cols);
    for (let r = 0; r < A.rows; r++)
      for (let c = 0; c < A.cols; c++)
        m.data[r][c] = A.data[r][c] + B.data[r][c];
    return m;
  }

  static subtract(A, B) {
    const m = new Matrix(A.rows, A.cols);
    for (let r = 0; r < A.rows; r++)
      for (let c = 0; c < A.cols; c++)
        m.data[r][c] = A.data[r][c] - B.data[r][c];
    return m;
  }

  /** Element-wise product (Hadamard) */
  static hadamard(A, B) {
    const m = new Matrix(A.rows, A.cols);
    for (let r = 0; r < A.rows; r++)
      for (let c = 0; c < A.cols; c++)
        m.data[r][c] = A.data[r][c] * B.data[r][c];
    return m;
  }

  /** Scalar multiplication */
  static scale(A, s) {
    const m = new Matrix(A.rows, A.cols);
    for (let r = 0; r < A.rows; r++)
      for (let c = 0; c < A.cols; c++)
        m.data[r][c] = A.data[r][c] * s;
    return m;
  }

  static transpose(A) {
    const m = new Matrix(A.cols, A.rows);
    for (let r = 0; r < A.rows; r++)
      for (let c = 0; c < A.cols; c++)
        m.data[c][r] = A.data[r][c];
    return m;
  }
}
