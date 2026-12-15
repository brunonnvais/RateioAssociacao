-- NSI-28 (SIGA v39.51; Bruno, 14/12/2026): dois modelos do comunicado do ABL — "Serviço realizado" e "Serviço programado"
-- (aviso prévio, assunto "COMUNICADO PRÉVIO") — e a escolha gravada no lançamento. Vazio = REALIZADO (o que existia).
-- Só ADD COLUMN NULL (DA-50: nenhum dado é apagado nem recriado).
ALTER TABLE `abl_modelos` ADD COLUMN `tipo` VARCHAR(16) NULL;

ALTER TABLE `abl_lancamentos` ADD COLUMN `comunicado_tipo` VARCHAR(16) NULL;
