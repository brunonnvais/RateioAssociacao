# Perguntas para o Pedro (teste de 12/12 e versões do SIGA)

Respostas curtas bastam. Cada pergunta diz o que o Pulso faz hoje, para a virada de jan/2027.
Atualizado em 16/12/2026.

## Clientes e áreas (ABL)

1. **Yusen em dois grupos.** Na v39.46, a Yusen (G2) e a Yusen Antiga Prefeitura (G2 ADM) têm os m² somados. No Pulso, cada
   cliente tem um grupo de origem. Para a virada, pode ficar como duas linhas (uma por grupo), ou precisa ser uma linha só,
   com a área somada?
2. **Xodó G1+G2 e Xodó G3.** No SIGA, os dois estão no grupo Diversos. São o mesmo cliente (um cadastro só) ou dois clientes
   de verdade? Se forem o mesmo, qual área vale em Diversos? O Pulso não junta os dois sozinho, porque haveria duas áreas no
   mesmo grupo.
3. **Yusen Extra.** É o mesmo cliente que a Yusen Logistics? Se for, ele passa a ter um consumo só por mês no G3. Hoje o
   Pulso pergunta na carga e só junta se você mandar.
4. **Setor Geral automático (v39.46).** O Pulso já faz o Setor Geral automático, mas ele só liga com dois parâmetros:
   o código do grupo do Setor Geral e os códigos dos grupos somados (no SIGA: G1, G2, G2 ADM, G3 e Diversos). Confirma essa
   lista de grupos? Quem estiver só no Setor Geral, sem área nos outros grupos, sai do Setor Geral. Está certo?

## Lixo orgânico

5. **Pesagens em kg.** O SIGA guarda só as frações (ex.: 1980/10100), não os kg da balança. A carga gera kg com as mesmas
   proporções (por isso o rateio bate centavo a centavo), mas os números não são os da balança. Você tem os kg reais da última
   pesagem para lançarmos?

## NF e ajustes

6. **NF que muda por lançamento.** No SIGA, o mesmo cliente às vezes emite NF (14,25%) e às vezes não, conforme o OPS (ex.:
   Sendas, Seara, Swift). Qual é a regra? Depende do tipo de serviço, do valor ou de outra coisa? Hoje o Pulso usa o cadastro
   do cliente e deixa mudar no lançamento, com justificativa.
7. **Ajuste do mês (item 19).** No Pulso, o ajuste manual entra sem aprovação um a um (DA-42). Ele exige justificativa, vai
   para a trilha e aparece como "Ajuste manual". A aprovação é a do fechamento do mês, que mostra todos os ajustes. No ABL, o
   ajuste está desligado por enquanto (DA-74). Para você está bom assim, ou cada ajuste precisa de aprovação própria?

## Comunicado (v39.51)

8. **Texto do "Serviço programado".** O Pulso já tem os dois modelos do comunicado (realizado e programado, com o assunto
   "COMUNICADO PRÉVIO" e o campo {{mesAno}}). Falta o texto do aviso prévio. Pode mandar o texto que a v39.51 usa (ou o
   backup da v39.51)?

## Arquivos que faltam

9. **HTMLs e backups das versões novas.** Só temos o SIGA v39.30 e o v39.45. Precisamos do HTML (ou do backup .json) da
   **v39.46 a v39.51** e da **v39.64**. Sem eles, as mudanças dessas versões foram feitas pela descrição dos cards.
10. **Backup real para o teste da carga.** Um backup .json do SIGA de dezembro, para repetirmos a carga na homologação com o
    de-para.

## CV

11. **CV com até 4 dígitos (v39.50).** O Pulso aceita no CV do gerador e do lixo só números, de 1 a 4 dígitos. Os 11 CVs do
    SIGA v39.45 cabem (2191, 2192, 2195, 2196, 2209 a 2214, 2817). Algum cliente tem CV com 5 dígitos ou letra?

## Fase 2 (ficam para depois dos rateios)

12. **NSI-36, PROJETOS (GEP, v39.48):** o que o módulo faz e quem usa?
13. **NSI-32, modo celular:** quais telas a equipe usa no celular?
14. **NSI-33, GMP:** o que é e o que precisa fazer?

### Projetos (GEP, v39.48): detalhes

O Pulso já tem a base do módulo, ainda fora da homologação: um projeto com nome, descrição e situação (ativo ou arquivado,
com justificativa), histórico de alterações e acesso só para o perfil que o administrador liberar. O resto depende das
respostas abaixo.

15. **GEP-1.** O GEP substitui o antigo "Cronograma de Implementação" do SIGA (compromissos com prazo, origem e situação), ou
    é outra coisa?
16. **GEP-2.** Que informações um projeto tem? Por exemplo: responsável (usuário do sistema ou texto), datas previstas e
    reais, orçamento e custo, cliente, área ou grupo ligado, prioridade, categoria. Dois projetos podem ter o mesmo nome?
17. **GEP-3.** Um projeto tem etapas, tarefas ou marcos? Cada um com prazo e responsável? Existe percentual de avanço? Se
    existe, como é calculado?
18. **GEP-4.** Quais são as situações de um projeto (ex.: planejado, em andamento, concluído, cancelado), quem muda e quando
    um projeto ou tarefa conta como atrasado ou em atenção?
19. **GEP-5.** Criar, alterar ou encerrar um projeto precisa da aprovação de outra pessoa, ou basta registrar quem fez?
20. **GEP-6.** Que saídas o GEP precisa: Excel, PDF, painel na tela inicial, envio por e-mail ou WhatsApp?
21. **GEP-7.** Os projetos que já estão no SIGA (v39.48 em diante) precisam ser trazidos para o Pulso? Em que chave do backup
    eles ficam?
22. **GEP-8.** O projeto guarda anexos (documentos, fotos, orçamentos)?
23. **GEP-9.** Todos que acessam o módulo veem todos os projetos, ou há projetos restritos (por área, cliente ou pessoa)?
