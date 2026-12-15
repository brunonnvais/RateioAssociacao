-- NSI-34 (SIGA v39.46): o total cobrado no lançamento ORIGINAL do ABL, para mostrar "a cobrar" (a diferença) depois das
-- alterações. Só acrescenta uma coluna anulável (DA-50: nada é apagado); lançamentos antigos ficam com NULL e o serviço usa o
-- resultado gravado enquanto o lançamento estiver na versão 1.
ALTER TABLE `abl_lancamentos` ADD COLUMN `total_original_centavos` BIGINT NULL;
