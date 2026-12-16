// Single CPU inference. stdin is the rendered prompt. stdout is counts then JSON.
#include "llama.h"
#include <algorithm>
#include <iostream>
#include <iterator>
#include <vector>
#include <string>

int main(int argc, char **argv) {
    if (argc != 3) return 1;
    llama_backend_init();
    auto params = llama_model_default_params();
    params.n_gpu_layers = 0;
    auto model = llama_model_load_from_file(argv[1], params);
    if (!model) return 2;
    auto vocab = llama_model_get_vocab(model);
    std::string prompt(std::istreambuf_iterator<char>(std::cin), {});
    std::vector<llama_token> tokens(prompt.size() + 8);
    int n = llama_tokenize(vocab, prompt.data(), prompt.size(), tokens.data(), tokens.size(), false, true);
    if (n <= 0 || n > 24000) return 3;
    auto options = llama_context_default_params();
    options.n_ctx = n + 4096;
    options.n_threads = options.n_threads_batch = 8;
    options.n_batch = 512;
    auto ctx = llama_init_from_model(model, options);
    if (!ctx) return 4;
    auto grammar = llama_sampler_init_grammar(vocab, argv[2], "root");
    if (!grammar) return 5;
    auto sampler = llama_sampler_chain_init(llama_sampler_chain_default_params());
    llama_sampler_chain_add(sampler, grammar);
    llama_sampler_chain_add(sampler, llama_sampler_init_greedy());
    for (int i = 0; i < n; i += 512) {
        if (llama_decode(ctx, llama_batch_get_one(tokens.data() + i, std::min(n-i, 512)))) return 6;
    }
    std::string output;
    int generated = 0;
    for (; generated < 4096; ++generated) {
        auto token = llama_sampler_sample(sampler, ctx, -1);
        if (llama_vocab_is_eog(vocab, token)) break;
        char piece[1024];
        int size = llama_token_to_piece(vocab, token, piece, sizeof(piece), 0, true);
        if (size < 0) return 7;
        output.append(piece, size);
        if (llama_decode(ctx, llama_batch_get_one(&token, 1))) return 8;
    }
    if (generated == 4096) { std::cerr << output.substr(0, 400) << std::endl; return 9; }
    std::cout << n << " " << generated << "\n" << output << std::endl;
    llama_sampler_free(sampler);
    llama_free(ctx);
    llama_model_free(model);
    llama_backend_free();
}
