-- DA-53 (Bruno, 30/10/2026) — código próprio do cliente, gerado pelo sistema e imutável (exibido como CLI-0001). É a chave
-- do desempate do maior resto em todos os rateios e vai na foto do fechamento; o nome curto pode ser renomeado sem afetar
-- cálculo. DA-50: coluna nova, preservando as linhas; os clientes existentes recebem o código pela ordem atual do cadastro
-- (nome curto, a ordem da lista de clientes), com o id só para desempatar.

ALTER TABLE `clientes` ADD COLUMN `codigo` INTEGER NULL;

UPDATE `clientes` c
  JOIN (SELECT `id`, ROW_NUMBER() OVER (ORDER BY `short_name`, `id`) AS `n` FROM `clientes`) o ON o.`id` = c.`id`
  SET c.`codigo` = o.`n`;

ALTER TABLE `clientes` MODIFY `codigo` INTEGER NOT NULL;

CREATE UNIQUE INDEX `clientes_codigo_key` ON `clientes`(`codigo`);

-- Escrito à mão (o Prisma não gera triggers): o código nunca muda depois de gravado, inclusive por SQL direto.
CREATE TRIGGER `clientes_codigo_immutable` BEFORE UPDATE ON `clientes` FOR EACH ROW
BEGIN
  IF NOT (OLD.`codigo` <=> NEW.`codigo`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'clientes.codigo e imutavel';
  END IF;
END;
