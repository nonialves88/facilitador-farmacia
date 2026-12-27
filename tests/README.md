# Regressão P0 — segurança de arquivos

Execute a partir da raiz do repositório, com Node.js 22 ou superior:

```sh
npm ci --prefix tests
npm test --prefix tests
npx --prefix tests playwright install chromium
npm run test:browser --prefix tests
```

Em Linux, use `playwright install --with-deps chromium` se necessário.

Os testes carregam a aplicação local em HTTP loopback (contexto seguro),
com dependências externas fixadas e verificadas pelo navegador. Não utilizam
arquivos de produção, dados de pacientes, credenciais ou serviços clínicos.
A exportação usa os exemplos existentes da interface sem modificações.
Os testes de funções encapsuladas utilizam uma cópia exclusivamente em
memória com um gancho de teste e hash CSP recalculado; o HTML publicado
não contém esse gancho.

Cobertura: hashes CSP, mapa SRI, ausência de parsers legados, importação
XLSX sintética (incluindo código com zero à esquerda), exportações de
reposição e faltas, extração PDF/DDE, composição de PDF e rejeição de
worker adulterado. O teste opcional com `NONI_CHROMIUM_PATH` usa um
Chromium instalado. `NONI_VENDOR_DIR` permite interceptar os bytes
originais de CDN em ambiente restrito, usando manifesto local com URL
por dependência. A execução padrão usa as CDNs reais.

Escopo: parsers, integridade das dependências carregadas e contenção
parcial por CSP; não constitui auditoria completa da aplicação ou de
todas as dependências. Arquivos com formatos especiais, PDFs complexos
e versões de navegadores diferentes exigem validação adicional.
