# Rateio do lixo orgânico — regras

Fonte: `07-rateios-lixo.js` do SIGA v39.30, função `lixoCalc` (07:51-87), e a planilha "RATEIO LIXO" (aba Cobrança
Agosto-26) que ela reproduz. Regra do Bruno: **siga o código do SIGA** (DA-14, DA-15). O oráculo
(`tests/oraculo/siga/lixo.js`) é essa função copiada sem alteração; o sistema novo é comparado com ele, cliente a cliente,
com tolerância de R$ 0,01.

Este documento entra **antes do código** (plano da E5). O exemplo resolvido da seção 4 usa a fixture de ago/2026, com os
clientes como códigos (DA-35).

## 1. Quem paga
O lixo é dividido entre três **grupos de peso** e a **Via**:

| Grupo | Quem é | No sistema novo |
|---|---|---|
| **Bloco G1/G2** | os clientes de G1 e G2, cada um com um % e um ajuste de ADM | distribuição `lixo.clientes` (% e ajuste de ADM, com vigência) |
| **Cliente dividido G2/G3** | no SIGA, o Xodó (restaurante e lanchonete) | parâmetro `lixo.cliente_g2g3` (o cliente, pelo id) |
| **Cliente com contrato fixo** | no SIGA, o Swift (G3) | parâmetro `lixo.cliente_contrato` (o cliente, pelo id) |
| **Via** (condomínio) | as áreas comuns | **não paga:** a parte dela é redistribuída entre os três grupos acima |

O cliente dividido G2/G3 também recebe uma fatia do bloco G1/G2 (passo 6). Os nomes do SIGA aparecem aqui só para descrever
a regra: o código não tem nenhum cliente fixo.

## 2. Entradas
**Do mês** (digitadas a cada competência; o SIGA zera estas três num mês novo, 07:83):
- lixo orgânico G1/G2 (R$);
- lixo orgânico G3 (R$);
- CADRI, a taxa anual da prefeitura, lançada no mês em que é paga (R$; normalmente zero).

**Parâmetros com vigência** (catálogo da E1; os valores entram pela tela, DA-43):

| Parâmetro | SIGA | Valor em ago/2026 |
|---|---|---|
| `lixo.caminhao` | `caminhao` (07:15) | R$ 5.250,00 |
| `lixo.pragas` | `pragas` (07:15) | R$ 907,85 |
| `lixo.adm_pct` | `admPct` (07:15) | 13,5% |
| `lixo.pesagem_g12`, `lixo.pesagem_cliente_g2g3`, `lixo.pesagem_cliente_contrato`, `lixo.pesagem_via` (kg) | `pesos` (07:16) | 1980, 3720, 1720 e 2680 kg (pesos 1980/10100…) |
| `lixo.ajuste_peso_g12`, `lixo.ajuste_peso_cliente_g2g3` | `ajPesos` (07:17) | +10 p.p., −10 p.p. |
| `lixo.cliente_g2g3_pct_g12` | `xodoPctG12` (07:18) | 5% |
| `lixo.contrato_valor` | `swiftContrato` (07:18) | R$ 3.500,00 |
| `lixo.contrato_parte_g12` | `swiftPartG12` (07:18) | 50% |
| `lixo.cliente_g2g3_parte_g2` | `xodoSplitG2` (07:18) | 52,67642024016139% (só informativo, DA-16) |
| `lixo.clientes` | `clientes` (07:21-26) | % e ajuste de ADM de cada cliente G1/G2 |

Os pesos vêm da pesagem de 10 dias do "Estudo Base". O sistema guarda a **pesagem em kg** e calcula cada peso como a
**fração exata** kg ÷ total da pesagem (DA-55), como o SIGA (1980/10100…): sem arredondamento nem ajuste.

## 3. Passo a passo (`lixoCalc`)
Toda a conta é exata (racional); só os valores finais viram centavos (seção 5).

1. **Lixo** = lixo G1/G2 + lixo G3 (07:52).
2. **Taxa adm.** = (lixo + caminhão + pragas) × `adm_pct` (07:53). O **CADRI fica fora** dessa base (DA-18a: reproduzir).
3. **Pool ADM** = caminhão + pragas + taxa adm. + CADRI (07:54).
4. **Total a ratear** = lixo + pool ADM (07:55).
5. **Pesos usados** (07:56):
   - peso de cada grupo = pesagem do grupo ÷ total da pesagem (DA-55);
   - bloco G1/G2: `pg` = peso G1/G2 + ajuste G1/G2;
   - cliente dividido: `px` = peso + ajuste;
   - cliente do contrato: `ps` = peso (sem ajuste);
   - Via: `pv` = peso (sem ajuste).

   **Fatia da Via** de cada grupo (07:57-58): `dv` = peso usado ÷ (pg + px + ps). A Via e o ADM são divididos por essas
   fatias.
6. **Parte do bloco G1/G2 que vai ao cliente dividido:** `xp` = `cliente_g2g3_pct_g12` ÷ 100 (07:59). Os clientes G1/G2
   somam 100% − xp entre eles.
7. **(A) Lixo** de cada grupo (07:60): `K` = lixo × peso usado. A Via também tem o seu `K.via` = lixo × pv, que não é
   cobrado: vai para o passo 8.
8. **(B) Distribuição da Via** (07:61-62): `L` = lixo × pv × fatia da Via do grupo.
   - O **cliente dividido** recebe, ainda em (B), a sua fatia do bloco: `L.dividido` += (K.g12 + L.g12) × xp. Ou seja, os 5%
     do lixo e da Via do bloco G1/G2 aparecem na coluna (B) dele, não na (A).
9. **(C) ADM** (07:63-65):
   - bloco G1/G2: `AB` de cada cliente = pool × fatia G1/G2 × % do cliente; `AB14` = Σ AB (o ADM dos 95% do bloco);
   - cliente dividido: pool × fatia G1/G2 × xp + pool × a fatia dele;
   - cliente do contrato: pool × a fatia dele.
10. **Cada cliente G1/G2** (07:69-75), com `j` = % do cliente ÷ 100:
    - (A) = K.g12 × j; (B) = L.g12 × j;
    - (C) = AB14 × (AB ÷ AB14 + ajuste de ADM ÷ 100). O ajuste de ADM move pontos percentuais do ADM **entre os clientes
      G1/G2** e é aplicado sobre o AB14, não sobre o pool inteiro (DA-18d: reproduzir). Como os ajustes somam zero, o
      AB14 continua inteiro.
11. **Contrato fixo** (07:66-68, 07:81):
    - calculado do cliente do contrato: `N` = K + L + M dele (seus A + B + C);
    - **excedente** = N − valor do contrato (só quando o contrato é maior que zero; sem contrato, o excedente é zero e ele
      paga o calculado);
    - o cliente do contrato **paga o valor do contrato**; a coluna "ajuste" dele é −excedente;
    - **parte do bloco:** `Og` = excedente × `contrato_parte_g12` (50%). Cada cliente G1/G2 recebe Og × j;
    - **o cliente dividido** recebe o resto do excedente, excedente × (1 − 50%), **mais** a fatia dele da parte do bloco,
      Og × xp (07:78).

      Por isso o excedente vai **52,5% ao cliente dividido e 47,5% aos clientes G1/G2** (50% + 5% de 50%; DA-14), e não
      50/50 como dizem as premissas escritas no SIGA (07:8).
    - **Abaixo do contrato** o excedente é negativo: o cliente do contrato paga o valor do contrato assim mesmo e a
      diferença vira **desconto** para os clientes G1/G2 e o cliente dividido (DA-15). Não há piso. O sistema mostra um
      AVISO quando isso acontece.
12. **Total de cada cliente** = (A) + (B) + (C) + ajuste do contrato.
13. **Divisão G2/G3 do cliente dividido** (07:79): parte G2 = total × `cliente_g2g3_parte_g2`; parte G3 = o resto. É só
    informativa: não muda nenhum valor cobrado (DA-16).

## 4. Exemplo resolvido: ago/2026 (fixture do SIGA)
Entradas: lixo G1/G2 R$ 3.405,12; lixo G3 R$ 12.504,52; CADRI zero; os parâmetros da tabela da seção 2. Bloco G1/G2:
CLI-28 3%, CLI-27 12% (+10 p.p. de ADM), CLI-26 8% (+10), CLI-30 49% (−45), CLI-31 23% (+25), CLI-07 0%. Soma 95%;
com os 5% do cliente dividido, 100%.

| Passo | Conta | Valor |
|---|---|---|
| 1 | 3.405,12 + 12.504,52 | lixo 15.909,64 |
| 2 | (15.909,64 + 5.250,00 + 907,85) × 13,5% | taxa adm. 2.979,11115 |
| 3 | 5.250,00 + 907,85 + 2.979,11115 + 0 | pool ADM 9.136,96115 |
| 4 | 15.909,64 + 9.136,96115 | **total 25.046,60115** |
| 5 | pg = 19,604% + 10 = 29,604%; px = 36,832% − 10 = 26,832%; ps = 17,030%; pv = 26,535% | fatias da Via: G1/G2 0,402965 · dividido 0,365229 · contrato 0,231806 |
| 7 | 15.909,64 × peso | (A) G1/G2 4.709,8835 · dividido 4.268,8242 · contrato 2.709,3644 · Via 4.221,5678 |
| 8 | 4.221,5678 × fatia; + (4.709,8835 + 1.701,1439) × 5% | (B) G1/G2 1.701,1439 · contrato 978,5845 · dividido 1.862,3908 |
| 9 | 9.136,96115 × fatia | AB14 3.497,7814 · (C) dividido 3.521,1780 · contrato 2.118,0018 |
| 11 | 2.709,3644 + 978,5845 + 2.118,0018 − 3.500 | calculado do contrato 5.805,9507; **excedente 2.305,9507**; Og 1.152,9753 |

Resultado por cliente (valores exatos do SIGA, até 4 casas):

| Cliente | (A) | (B) | (C) | ajuste do contrato | **Total** |
|---|---:|---:|---:|---:|---:|
| CLI-28 (3%) | 141,2965 | 51,0343 | 110,4563 | 34,5893 | **337,3763** |
| CLI-27 (12%, +10) | 565,1860 | 204,1373 | 791,6032 | 138,3570 | **1.699,2835** |
| CLI-26 (8%, +10) | 376,7907 | 136,0915 | 644,3282 | 92,2380 | **1.249,4484** |
| CLI-30 (49%, −45) | 2.307,8429 | 833,5605 | 230,1172 | 564,9579 | **3.936,4786** |
| CLI-31 (23%, +25) | 1.083,2732 | 391,2631 | 1.721,2766 | 265,1843 | **3.460,9973** |
| CLI-07 (0%) | 0 | 0 | 0 | 0 | **0** |
| Cliente dividido G2/G3 | 4.268,8242 | 1.862,3908 | 3.521,1780 | 1.210,6241 | **10.863,0171** |
| Cliente do contrato | 2.709,3644 | 978,5845 | 2.118,0018 | −2.305,9507 | **3.500,0000** |
| **Total cobrado** | | | | 0 | **25.046,60115** |

- **Conferência do excedente:** clientes G1/G2 recebem 34,59 + 138,36 + 92,24 + 564,96 + 265,18 = 1.095,33 = 47,5% de
  2.305,95; o cliente dividido, 1.210,62 = 52,5%.
- **Divisão G2/G3 do cliente dividido (informativa):** G2 5.722,2485; G3 5.140,7686.
- **Abaixo do contrato** (mesmos parâmetros, lixo G1/G2 R$ 1.000 e G3 R$ 1.000): calculado do contrato 2.146,33; excedente
  −1.353,67; o cliente do contrato paga 3.500,00 e todos os ajustes dos demais ficam negativos (desconto). Total 9.259,16.

## 5. Centavos (o que muda em relação ao SIGA)
O SIGA não arredonda: só a tela arredonda cada valor sozinho. Em ago/2026, a soma dos clientes arredondados dá
**25.046,61**, contra o total de 25.046,60 (o resíduo de 1 centavo da seção 5 do plano).

No sistema novo (regra do projeto: centavos fechando pelo maior resto):
1. **Um pool só**, com o total de cada pagador (clientes G1/G2, cliente dividido e cliente do contrato). Ele fecha exatamente
   no total arredondado: **25.046,60**.
2. O cliente do contrato paga um valor exato em centavos (3.500,00): nunca recebe centavo de sobra.
3. Desempate pelo código do cliente (DA-52, DA-53).
4. As colunas (A), (B), (C) e o ajuste de cada cliente são divididas em centavos dentro do total dele, também pelo maior
   resto: Σ colunas = total do cliente, sempre exato.

Em ago/2026, os 4 centavos de sobra vão para CLI-30, CLI-26, CLI-31 e o cliente dividido (maiores frações). O CLI-28 fica
com **337,37**, onde o SIGA mostra 337,38: diferença de 0,0063, dentro da tolerância de R$ 0,01.

## 6. Controles
No SIGA são só avisos na tela (07:136-139). No sistema novo, os quatro primeiros **recusam o cálculo** (não grava; sem
cálculo, a trava do fechamento da DA-54 impede fechar), assim como o total negativo de um cliente (DA-56). Os demais são
AVISOS.

| Controle | Regra | No sistema novo |
|---|---|---|
| Soma dos % | Σ % dos clientes G1/G2 + % do cliente dividido = 100 | recusa |
| Ajustes de ADM | Σ ajustes de ADM = 0 | recusa |
| Pesos | os ajustes de peso (G1/G2 e cliente dividido) somam zero, para os pesos usados somarem 100%; pesagem total maior que zero (DA-55) | recusa (no SIGA aparece só como "cobrado ≠ total") |
| Cobrado = total | Σ dos pagadores = total a ratear (exato) | recusa (consequência dos três de cima; fica como garantia) |
| Contrato acima do calculado | o cliente do contrato calculado abaixo do contrato: desconto dos demais (DA-15) | AVISO |
| Total de cliente negativo | ex.: ajuste de peso maior que a pesagem; ajuste de ADM negativo num cliente com 0%; desconto do contrato (DA-56) | recusa, dizendo o cliente e o ajuste que causou |
| Peso usado negativo | ajuste de peso maior que a pesagem do grupo | AVISO (e, se deixar algum total negativo, a recusa acima) |

Também recusa: lixo, caminhão, pragas ou CADRI negativos; cliente dividido ou cliente do contrato que também esteja na
distribuição do bloco G1/G2; parâmetro que falte no mês.

## 7. O que fica para a E6
- **Extrato do cliente** (07:243-257, `lixoVisaoCliente`): três linhas — "Lixo orgânico – destinação final" (A), "Serviço de
  coleta" (B) e "Custos ADM e preservação" (C + ajuste do contrato, que não é anunciado). Para o cliente do contrato, as
  três linhas são proporcionais ao valor do contrato. Os rótulos com dois sentidos são a DA-18b.
- Cliente com total zero (CLI-07 no exemplo) fica no cadastro, sem demonstrativo (DA-18c).
- Excel interno com todos os nomes.

## 8. Decisões
| ID | Situação | Efeito |
|---|---|---|
| DA-14 | decidida | excedente 52,5% / 47,5% (passo 11) |
| DA-15 | decidida | abaixo do contrato, desconto dos demais, com AVISO (passo 11) |
| DA-16 | aberta (proposta: parâmetro informativo) | divisão G2/G3 do cliente dividido (passo 13) |
| DA-18 | aberta (propostas: reproduzir a e d; b e c na E6) | CADRI fora da taxa adm.; ajuste sobre o AB14; rótulos; cliente com 0% |
| DA-55 | decidida | pesagem em kg; pesos como fração exata kg ÷ total |
| DA-56 | decidida | total negativo de cliente recusa o cálculo; crédito só como ajuste em R$ com justificativa |
