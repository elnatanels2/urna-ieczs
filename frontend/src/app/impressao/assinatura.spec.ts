import { assinarSha512 } from './assinatura';

const CHAVE = `-----BEGIN PRIVATE KEY-----
MIICeAIBADANBgkqhkiG9w0BAQEFAASCAmIwggJeAgEAAoGBAN2OOFfgd5SkXrPO
VUG6eGpfoJ6/u66oPmmY1RwdLT+gUa8CIjASaNl0EAX2kJYcKxPNbJ3hKksoJaa8
xCKQehGtdy+ORf8WpXmyjYfTJ8+UsW1IYELpjecqOSV6qh4EIk6vt88oPx0jeYJJ
Da4p3zF5W9WiXCcnfQYjqHNP0XRbAgMBAAECgYEAxyKiX9HgiVinyiMlnDtXKf0j
qCwbLCQKXO1Cds9+sRaO9KcNRXn2haT9Fe8FC/brfRQBkXIlioHePZyjCZIkM/0V
fkgtlVfMCM26a+1ztnRiyFJHAo21HhApUErQlAU1gb/hCuWmnixSqIFf7jtZfC1h
CYMcF8Jspm7vn+EeOqECQQD08mjjaCtLPgaiihwB6HAEvuTZBm2iJuVy7syC0uZ6
EFwMyMy0dDaXsDWKZ94GEHUv5lI6DEkjqtxQd0eBXrIrAkEA542Yx5gScusVD11l
wnbOgqpAenHbwo9pi2qF8JVeC6/LQ7kIkYVtLjEoDA+Oi3Xe9bPOAos6xNmqR+qK
gaiekQJAG3S4kRTyFWMEd1+nuAcH12BWYoU38L8PZQyjW96r+u6ugrhXSbrlC6ey
uKrf1iouGIpmmR8ba6YRP+u+1h95NQJBANI/hND+qQnFoOrBoGtRmzOTyVYk2ikw
NOKNR67qwWkVJxiIA1q27yr5IWbKHWFOFrO8nrs6lpM1HOON+FPAurECQQCrmPyn
YhGOHSDBRUXEFFxFoAIEXkxcxJtlwQbSjCN5/t0qxbmFISheOHQUEO/P1GnhrPxj
4Ce5MJGUAbdYaVLp
-----END PRIVATE KEY-----`;

describe('assinatura QZ', () => {
  it('assina no formato SHA512withRSA', () => {
    expect(assinarSha512(CHAVE, 'urna')).toBe(
      'U+Mm//Yc8DpEZ4mkEHVP8KgRDbUkGS6ZGnNj34X05WHjIO+0PQYXzjrFThCS7j2u0F5pfi1IfOlAQY0oT1iXHPz5X3B1MCww/I3Ab6KMJCPW25izizZGH9DbZ43uXK6V5UpLtRX7t3ewCo56Ln0yQ76Z/9Q4D1TFbXn6k4h7PvI=',
    );
  });

  it('recusa chave com senha', () => {
    expect(() => assinarSha512('Proc-Type: 4,ENCRYPTED', 'urna')).toThrow(/senha/);
  });
});
