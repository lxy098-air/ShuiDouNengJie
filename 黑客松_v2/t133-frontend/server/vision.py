import json
import os
import sys

os.environ.setdefault('HF_HUB_DISABLE_PROGRESS_BARS', '1')
os.environ.setdefault('TOKENIZERS_PARALLELISM', 'false')

import torch
from PIL import Image
from transformers import AutoModel, AutoTokenizer
from transformers.models.bit.image_processing_pil_bit import BitImageProcessorPil
from transformers.models.siglip.image_processing_pil_siglip import SiglipImageProcessorPil
from server.vision_labels import BACKGROUND, LABELS


LOGIT_FLOORS = {'place': -9.4, 'event': -9.1}
NEIGHBOR_POLICIES = {
    # Place relies more on spatial appearance. Event relies more on semantic agreement.
    'place': {'visual_weight': .65, 'min_visual': .73, 'min_semantic': .66, 'min_combined': .76},
    'event': {'visual_weight': .35, 'min_visual': .69, 'min_semantic': .73, 'min_combined': .76},
}


def report(**payload):
    print(json.dumps(payload, ensure_ascii=True), flush=True)


def prompt_catalog():
    prompts, groups = [], {}
    for category, labels in LABELS.items():
        groups[category] = []
        for examples in [*labels.values(), BACKGROUND[category]]:
            groups[category].append(slice(len(prompts), len(prompts) + len(examples)))
            prompts.extend(examples)
    return prompts, groups


def dual_review(query, options, names, direct_labels, similarities, category):
    semantic, visual = similarities
    policy = NEIGHBOR_POLICIES[category]
    semantic = semantic[query]
    visual = visual[query]
    combined = visual * policy['visual_weight'] + semantic * (1 - policy['visual_weight'])
    agreement = (visual >= policy['min_visual']) & (semantic >= policy['min_semantic']) & (combined >= policy['min_combined'])
    agreement[query] = False
    ranked = combined.masked_fill(~agreement, -1).topk(min(9, len(combined))).indices.tolist()
    votes = {}
    for neighbor in ranked:
        if not agreement[neighbor]:
            break
        label = direct_labels[neighbor]
        if label not in options:
            continue
        entries = votes.setdefault(label, [])
        if len(entries) < 4:
            entries.append(neighbor)
    if not votes:
        return None, {}
    ordered = sorted(votes, key=lambda label: sum(float(combined[n]) for n in votes[label]), reverse=True)
    label = ordered[0]
    neighbors = votes[label]
    if len(neighbors) < 2 or (len(ordered) > 1 and len(neighbors) <= len(votes[ordered[1]])):
        return None, {}
    return names[label], {'neighbors': len(neighbors), 'semantic': round(float(semantic[neighbors].mean()), 3),
                         'visual': round(float(visual[neighbors].mean()), 3)}


def evaluate_labels(logits, groups, similarities, references, category):
    # Require support from more than one description and compare against examples with no visible cue.
    scores = []
    for group in groups:
        best = logits[:, group].topk(2, dim=1).values
        scores.append(best[:, 0] * .75 + best[:, 1] * .25)
    scores = torch.stack(scores, dim=1)
    values, indices = scores[:, :-1].topk(2, dim=1)
    strongest = values[:, 0]
    margin = strongest - values[:, 1]
    background_margin = strongest - scores[:, -1]
    floor = LOGIT_FLOORS[category]
    direct = (strongest >= floor) & (margin >= .60) & (background_margin >= .40)
    names = list(LABELS[category])
    direct_labels = [int(indices[index, 0]) if direct[index] else -1 for index in range(len(direct))]
    for item in references:
        tags = item['vision']['tags'].get(category, [])
        route = item['vision']['evidence'].get(category, {}).get('route')
        direct_labels.append(names.index(tags[0]) if route == 'direct' and tags and tags[0] in names else -1)
    results = []
    for index, top in enumerate(strongest):
        support = {}
        if direct[index]:
            label, route = names[int(indices[index, 0])], 'direct'
        else:
            options = {int(candidate) for value, candidate in zip(values[index], indices[index])
                       if value >= floor - 1.6 and top - value <= .9 and value - scores[index, -1] >= .30}
            label, support = dual_review(index, options, names, direct_labels, similarities, category) if options else (None, {})
            route = 'reviewed' if label else 'uncertain'
        results.append(([label] if label else [], {'route': route, 'score': round(float(top.sigmoid()), 6),
                                                   'margin': round(float(margin[index]), 3), **support}))
    return results


def main():
    request = json.load(sys.stdin)
    photos = request if isinstance(request, list) else request['photos']
    references = [] if isinstance(request, list) else request.get('references', [])
    if not photos:
        return
    torch.set_num_threads(max(1, min(6, os.cpu_count() or 1)))
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    semantic_id = os.environ.get('MEMORY_SIGLIP_MODEL', 'google/siglip2-base-patch16-224')
    visual_id = os.environ.get('MEMORY_DINO_MODEL', 'facebook/dinov2-small')
    report(stage='加载模型', message=f'SigLIP 2 和 DINOv2，设备 {device}')
    tokenizer = AutoTokenizer.from_pretrained(semantic_id)
    processor = SiglipImageProcessorPil.from_pretrained(semantic_id)
    semantic = AutoModel.from_pretrained(semantic_id).to(device).eval()
    visual_processor = BitImageProcessorPil.from_pretrained(visual_id)
    visual = AutoModel.from_pretrained(visual_id).to(device).eval()
    prompts, groups = prompt_catalog()
    semantics, visuals, all_logits = [], [], []
    with torch.inference_mode():
        text = tokenizer(prompts, padding='max_length', truncation=True,
                         max_length=semantic.config.text_config.max_position_embeddings, return_tensors='pt').to(device)
        text_vectors = torch.nn.functional.normalize(semantic.get_text_features(**text).pooler_output)
        for start in range(0, len(photos), 4):
            batch = []
            for photo in photos[start:start + 4]:
                with Image.open(photo['path']) as image:
                    batch.append(image.convert('RGB'))
            images = processor(images=batch, return_tensors='pt').to(device)
            features = torch.nn.functional.normalize(semantic.get_image_features(**images).pooler_output)
            pixels = visual_processor(images=batch, return_tensors='pt').to(device)
            visual_features = torch.nn.functional.normalize(visual(**pixels).pooler_output)
            logits = (features @ text_vectors.T) * semantic.logit_scale.exp() + semantic.logit_bias
            semantics.extend(features.cpu())
            visuals.extend(visual_features.cpu())
            all_logits.extend(logits.cpu())
            report(stage='视觉分析', message=f'已计算 {len(semantics)}/{len(photos)} 张照片的双模型特征')

    visual_matrix = torch.stack(visuals)
    semantic_matrix = torch.stack(semantics)
    known = [item for item in references if len(item['vision'].get('semantic', [])) == semantic_matrix.shape[1]
             and len(item['vision'].get('visual', [])) == visual_matrix.shape[1]]
    if known:
        semantic_neighborhood = torch.cat((semantic_matrix, torch.tensor([item['vision']['semantic'] for item in known])))
        visual_neighborhood = torch.cat((visual_matrix, torch.tensor([item['vision']['visual'] for item in known])))
    else:
        semantic_neighborhood, visual_neighborhood = semantic_matrix, visual_matrix
    similarities = (semantic_matrix @ semantic_neighborhood.T, visual_matrix @ visual_neighborhood.T)
    logits = torch.stack(all_logits)
    evaluated = {category: evaluate_labels(logits, columns, similarities, known, category)
                 for category, columns in groups.items()}
    for index, photo in enumerate(photos):
        tags = {category: outcomes[index][0] for category, outcomes in evaluated.items()}
        evidence = {category: outcomes[index][1] for category, outcomes in evaluated.items()}
        report(id=photo['id'], vision={
            'tags': tags, 'evidence': evidence,
            'semantic': [round(value, 6) for value in semantics[index].tolist()],
            'visual': [round(value, 6) for value in visuals[index].tolist()],
        })


if __name__ == '__main__':
    main()
