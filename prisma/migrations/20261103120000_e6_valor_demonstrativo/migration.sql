-- E6 (DA-62, decidida pelo Bruno no QA da E6): o valor de cada documento emitido, em centavos, para saber se mudou quando o mês
-- reaberto é fechado e emitido de novo. Só acrescenta uma coluna que aceita vazio: os documentos já emitidos ficam com null e
-- nada é apagado ou recriado (DA-50).

-- AlterTable
ALTER TABLE `demonstrativos` ADD COLUMN `valor_centavos` BIGINT NULL;

