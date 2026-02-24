import { ProdutoService } from "../src/lib/produto-service";

async function executarLimpeza() {
  console.log('🚀 Iniciando limpeza de produtos arquivados antigos...');
  
  try {
    const resultados = await ProdutoService.limparArquivadosAntigos(120); 
    
    console.log(`✅ Limpeza concluída:`);
    console.log(`   - Produtos excluídos: ${resultados.filter(r => r.status === 'EXCLUIDO').length}`);
    console.log(`   - Erros: ${resultados.filter(r => r.status === 'ERRO').length}`);
    
    if (resultados.filter(r => r.status === 'ERRO').length > 0) {
      console.log('\n📋 Detalhes dos erros:');
      resultados.filter(r => r.status === 'ERRO').forEach(erro => {
        console.log(`   - ${erro.nome} (ID: ${erro.id}): ${erro.erro}`);
      });
    }
  } catch (error) {
    console.error('❌ Erro na limpeza:', error);
    process.exit(1);
  }
}

if (require.main === module) {
  executarLimpeza()
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
}

export { executarLimpeza };