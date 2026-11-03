-- E6 (ressalva da E4; B7 da E1): chaves estrangeiras em abl_participantes (lançamento, cliente e grupo), RESTRICT no apagar.
-- Só acrescenta índices e restrições: nenhum dado é apagado ou recriado (DA-50). Nada se apaga no sistema (cliente e grupo
-- inativam; o lançamento é marcado como excluído), então as restrições só barram um participante órfão.

-- CreateIndex
CREATE INDEX `abl_participantes_cliente_id_idx` ON `abl_participantes`(`cliente_id`);

-- CreateIndex
CREATE INDEX `abl_participantes_grupo_id_idx` ON `abl_participantes`(`grupo_id`);

-- AddForeignKey
ALTER TABLE `abl_participantes` ADD CONSTRAINT `abl_participantes_lancamento_id_fkey` FOREIGN KEY (`lancamento_id`) REFERENCES `abl_lancamentos`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `abl_participantes` ADD CONSTRAINT `abl_participantes_cliente_id_fkey` FOREIGN KEY (`cliente_id`) REFERENCES `clientes`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `abl_participantes` ADD CONSTRAINT `abl_participantes_grupo_id_fkey` FOREIGN KEY (`grupo_id`) REFERENCES `grupos`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

