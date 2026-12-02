const M = 0xffffffffffffffffn;

const K: bigint[] = [
  0x428a2f98d728ae22n, 0x7137449123ef65cdn, 0xb5c0fbcfec4d3b2fn, 0xe9b5dba58189dbbcn,
  0x3956c25bf348b538n, 0x59f111f1b605d019n, 0x923f82a4af194f9bn, 0xab1c5ed5da6d8118n,
  0xd807aa98a3030242n, 0x12835b0145706fben, 0x243185be4ee4b28cn, 0x550c7dc3d5ffb4e2n,
  0x72be5d74f27b896fn, 0x80deb1fe3b1696b1n, 0x9bdc06a725c71235n, 0xc19bf174cf692694n,
  0xe49b69c19ef14ad2n, 0xefbe4786384f25e3n, 0x0fc19dc68b8cd5b5n, 0x240ca1cc77ac9c65n,
  0x2de92c6f592b0275n, 0x4a7484aa6ea6e483n, 0x5cb0a9dcbd41fbd4n, 0x76f988da831153b5n,
  0x983e5152ee66dfabn, 0xa831c66d2db43210n, 0xb00327c898fb213fn, 0xbf597fc7beef0ee4n,
  0xc6e00bf33da88fc2n, 0xd5a79147930aa725n, 0x06ca6351e003826fn, 0x142929670a0e6e70n,
  0x27b70a8546d22ffcn, 0x2e1b21385c26c926n, 0x4d2c6dfc5ac42aedn, 0x53380d139d95b3dfn,
  0x650a73548baf63den, 0x766a0abb3c77b2a8n, 0x81c2c92e47edaee6n, 0x92722c851482353bn,
  0xa2bfe8a14cf10364n, 0xa81a664bbc423001n, 0xc24b8b70d0f89791n, 0xc76c51a30654be30n,
  0xd192e819d6ef5218n, 0xd69906245565a910n, 0xf40e35855771202an, 0x106aa07032bbd1b8n,
  0x19a4c116b8d2d0c8n, 0x1e376c085141ab53n, 0x2748774cdf8eeb99n, 0x34b0bcb5e19b48a8n,
  0x391c0cb3c5c95a63n, 0x4ed8aa4ae3418acbn, 0x5b9cca4f7763e373n, 0x682e6ff3d6b2b8a3n,
  0x748f82ee5defb2fcn, 0x78a5636f43172f60n, 0x84c87814a1f0ab72n, 0x8cc702081a6439ecn,
  0x90befffa23631e28n, 0xa4506cebde82bde9n, 0xbef9a3f7b2c67915n, 0xc67178f2e372532bn,
  0xca273eceea26619cn, 0xd186b8c721c0c207n, 0xeada7dd6cde0eb1en, 0xf57d4f7fee6ed178n,
  0x06f067aa72176fban, 0x0a637dc5a2c898a6n, 0x113f9804bef90daen, 0x1b710b35131c471bn,
  0x28db77f523047d84n, 0x32caab7b40c72493n, 0x3c9ebe0a15c9bebcn, 0x431d67c49c100d4cn,
  0x4cc5d4becb3e42b6n, 0x597f299cfc657e2an, 0x5fcb6fab3ad6faecn, 0x6c44198c4a475817n,
];

/** SHA-512withRSA em PKCS#1 v1.5. Funciona em http, sem WebCrypto. */
export function assinarSha512(pem: string, dados: string): string {
  if (/ENCRYPTED/i.test(pem)) throw new Error('A chave privada está com senha. Gere outra no QZ Tray, sem senha.');
  const der = pemParaDer(pem);
  const { modulo, expoente } = lerChave(der);
  const bloco = emsaPkcs1(sha512(new TextEncoder().encode(dados)), tamanho(modulo));
  const assinatura = modPow(bytesParaInteiro(bloco), expoente, modulo);
  return base64(inteiroParaBytes(assinatura, tamanho(modulo)));
}

function sha512(dados: Uint8Array): Uint8Array {
  const bits = BigInt(dados.length) * 8n;
  const total = Math.ceil((dados.length + 17) / 128) * 128;
  const buf = new Uint8Array(total);
  buf.set(dados);
  buf[dados.length] = 0x80;
  const visao = new DataView(buf.buffer);
  visao.setBigUint64(total - 8, bits);

  let h = [
    0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n,
    0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n,
  ];
  for (let off = 0; off < total; off += 128) {
    const w: bigint[] = [];
    for (let i = 0; i < 16; i++) w[i] = visao.getBigUint64(off + i * 8);
    for (let i = 16; i < 80; i++) {
      const s0 = rotr(w[i - 15], 1) ^ rotr(w[i - 15], 8) ^ (w[i - 15] >> 7n);
      const s1 = rotr(w[i - 2], 19) ^ rotr(w[i - 2], 61) ^ (w[i - 2] >> 6n);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) & M;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 80; i++) {
      const s1 = rotr(e, 14) ^ rotr(e, 18) ^ rotr(e, 41);
      const ch = (e & f) ^ ((~e & M) & g);
      const t1 = (hh + s1 + ch + K[i] + w[i]) & M;
      const s0 = rotr(a, 28) ^ rotr(a, 34) ^ rotr(a, 39);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) & M;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) & M;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) & M;
    }
    const novo = [a, b, c, d, e, f, g, hh];
    h = h.map((valor, i) => (valor + novo[i]) & M);
  }
  const saida = new Uint8Array(64);
  const final = new DataView(saida.buffer);
  h.forEach((valor, i) => final.setBigUint64(i * 8, valor));
  return saida;
}

function rotr(valor: bigint, bits: number): bigint {
  return ((valor >> BigInt(bits)) | (valor << BigInt(64 - bits))) & M;
}

const PREFIXO_SHA512 = Uint8Array.from([
  0x30, 0x51, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x03, 0x05, 0x00, 0x04, 0x40,
]);

function emsaPkcs1(resumo: Uint8Array, octetos: number): Uint8Array {
  const info = juntar(PREFIXO_SHA512, resumo);
  const enchimento = octetos - info.length - 3;
  if (enchimento < 8) throw new Error('A chave privada é curta demais.');
  const bloco = new Uint8Array(octetos);
  bloco[0] = 0x00;
  bloco[1] = 0x01;
  bloco.fill(0xff, 2, 2 + enchimento);
  bloco[2 + enchimento] = 0x00;
  bloco.set(info, 3 + enchimento);
  return bloco;
}

function lerChave(der: Uint8Array): { modulo: bigint; expoente: bigint } {
  const raiz = lerCampo(der, 0);
  if (raiz.tag !== 0x30) throw new Error('A chave privada não está em PEM válido.');
  const versao = lerCampo(raiz.valor, 0);
  const segundo = lerCampo(raiz.valor, versao.fim);
  const pkcs1 = segundo.tag === 0x30 ? conteudoPkcs8(raiz.valor, segundo.fim) : raiz.valor;
  const numeros: bigint[] = [];
  let pos = 0;
  while (pos < pkcs1.length && numeros.length < 4) {
    const campo = lerCampo(pkcs1, pos);
    if (campo.tag === 0x02) numeros.push(inteiro(campo.valor));
    pos = campo.fim;
  }
  if (numeros.length < 4) throw new Error('Não foi possível ler o módulo da chave privada.');
  return { modulo: numeros[1], expoente: numeros[3] };
}

function conteudoPkcs8(corpo: Uint8Array, inicio: number): Uint8Array {
  const chave = lerCampo(corpo, inicio);
  if (chave.tag !== 0x04) throw new Error('A chave privada precisa ser PKCS#8 ou PKCS#1, sem senha.');
  const sequencia = lerCampo(chave.valor, 0);
  return sequencia.tag === 0x30 ? sequencia.valor : chave.valor;
}

function lerCampo(bytes: Uint8Array, inicio: number): { tag: number; valor: Uint8Array; fim: number } {
  const tag = bytes[inicio];
  let tamanho = bytes[inicio + 1];
  let pos = inicio + 2;
  if (tamanho & 0x80) {
    const n = tamanho & 0x7f;
    tamanho = 0;
    for (let i = 0; i < n; i++) tamanho = (tamanho * 256) + bytes[pos++];
  }
  return { tag, valor: bytes.subarray(pos, pos + tamanho), fim: pos + tamanho };
}

function inteiro(bytes: Uint8Array): bigint {
  let valor = 0n;
  const inicio = bytes[0] === 0 ? 1 : 0;
  for (let i = inicio; i < bytes.length; i++) valor = (valor << 8n) | BigInt(bytes[i]);
  return valor;
}

function bytesParaInteiro(bytes: Uint8Array): bigint {
  let valor = 0n;
  for (const byte of bytes) valor = (valor << 8n) | BigInt(byte);
  return valor;
}

function inteiroParaBytes(valor: bigint, octetos: number): Uint8Array {
  const saida = new Uint8Array(octetos);
  let resto = valor;
  for (let i = octetos - 1; i >= 0; i--) {
    saida[i] = Number(resto & 0xffn);
    resto >>= 8n;
  }
  return saida;
}

function tamanho(modulo: bigint): number {
  let bits = 0;
  let valor = modulo;
  while (valor > 0n) {
    valor >>= 1n;
    bits++;
  }
  return Math.ceil(bits / 8);
}

function modPow(base: bigint, expoente: bigint, modulo: bigint): bigint {
  let resultado = 1n;
  let b = base % modulo;
  let e = expoente;
  while (e > 0n) {
    if (e & 1n) resultado = (resultado * b) % modulo;
    e >>= 1n;
    b = (b * b) % modulo;
  }
  return resultado;
}

function pemParaDer(pem: string): Uint8Array {
  const corpo = pem.replace(/-----BEGIN [^-]+-----/g, '').replace(/-----END [^-]+-----/g, '').replace(/\s+/g, '');
  const binario = atob(corpo);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return bytes;
}

function juntar(...partes: Uint8Array[]): Uint8Array {
  const saida = new Uint8Array(partes.reduce((total, parte) => total + parte.length, 0));
  let pos = 0;
  for (const parte of partes) {
    saida.set(parte, pos);
    pos += parte.length;
  }
  return saida;
}

function base64(bytes: Uint8Array): string {
  let texto = '';
  for (const byte of bytes) texto += String.fromCharCode(byte);
  return btoa(texto);
}
