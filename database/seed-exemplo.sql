
USE zenith_clinica;

UPDATE servicos_precos SET preco = 450.00 WHERE nome = 'Neurologia clínica' AND preco IS NULL;
UPDATE servicos_precos SET preco = 480.00 WHERE nome = 'Memória e cognição' AND preco IS NULL;
UPDATE servicos_precos SET preco = 420.00 WHERE nome = 'Cefaleia e dor'     AND preco IS NULL;
UPDATE servicos_precos SET preco = 250.00 WHERE nome = 'Retorno'            AND preco IS NULL;
