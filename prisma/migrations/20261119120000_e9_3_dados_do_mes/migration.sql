-- E9.3 (DA-81, Bruno, 19/11/2026): dado do mês é lançamento na competência aberta, sem aprovação. O preço do diesel (C8) e
-- as pesagens do lixo (kg, DA-55) passam a ter um campo no mês; vazio = o parâmetro vigente (os meses já lançados não mudam).
-- Só ADD COLUMN NULL (DA-50: nenhum dado é apagado nem recriado).
ALTER TABLE `gerador_meses` ADD COLUMN `preco_diesel` VARCHAR(40) NULL;

ALTER TABLE `lixo_meses`
  ADD COLUMN `pesagem_g12` VARCHAR(40) NULL,
  ADD COLUMN `pesagem_cliente_g2g3` VARCHAR(40) NULL,
  ADD COLUMN `pesagem_cliente_contrato` VARCHAR(40) NULL,
  ADD COLUMN `pesagem_via` VARCHAR(40) NULL;
