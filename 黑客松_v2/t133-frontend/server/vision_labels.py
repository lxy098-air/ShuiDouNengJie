"""Visual cues for the album's two automatic label fields."""

LABELS = {
    'place': {
        '室内会场': (
            'a decorated indoor event venue with a stage and a backdrop',
            'a party in an indoor hall with balloons and colorful decorations',
            'people posing in front of a decorated indoor party backdrop',
            'an indoor banquet hall or function room with a decorated stage',
        ),
        '家里': (
            'a photo taken inside a home with a sofa and household furniture',
            'people in a family living room at home',
            'the interior of a home or apartment',
        ),
        '户外': (
            'people outside in the open air in daylight',
            'an outdoor setting with trees or the open sky behind people',
            'an outdoor scene with an open sky and natural daylight',
        ),
        '餐厅': ('a restaurant interior with dining tables and place settings', 'people sitting at a table in a restaurant'),
        '厨房': ('a kitchen with a counter and stove', 'the interior of a kitchen'),
        '公园': ('a public park with landscaped paths and grass', 'a garden or a park with paths and trees'),
        '海边': ('a photo of a beach beside the sea', 'an outdoor landscape of a beach or seashore'),
        '湖边': ('a lake surrounded by land', 'the outdoor shore of a lake'),
        '山地': ('a clear photo showing the mountains', 'a photo of a mountain landscape'),
        '雪地': ('a snowy landscape and people in the snow', 'a snow-covered outdoor landscape'),
        '街道': ('an urban street with shops and buildings', 'people in a street outdoors in a city'),
        '学校': ('the interior of a school classroom', 'people on a school campus'),
        '寺庙': ('the grounds of a temple or shrine', 'people visiting a temple with ornate architecture'),
        '乡村': ('a photo of the countryside or a rural village', 'a rural outdoor landscape with fields'),
        '商场': ('people inside a shopping mall with stores', 'the interior of a shopping mall'),
        '动物园': ('an enclosure and visitors at a zoo', 'people visiting animals at a zoo'),
    },
    'event': {
        '合影': (
            'two or more people posing side by side for a photograph',
            'a posed portrait of a group of people looking at the camera',
            'a group photo at a celebration',
            'a posed photo of several people smiling together at the camera',
        ),
        '庆祝': (
            'people celebrating together in a room with colorful decorations',
            'a festive ceremony or a party with people giving gifts',
            'people gathered at a celebration with festive decorations and flowers',
        ),
        '生日': (
            'a birthday celebration with a cake or balloons',
            'a birthday party with a cake and candles',
            'people cutting a birthday cake at a birthday party',
            'a birthday cake with candles',
        ),
        '婚礼': (
            'a wedding ceremony with a bride and a groom',
            'a couple taking part in a wedding ceremony with flower garlands',
            'a bride and groom surrounded by guests at a wedding celebration',
        ),
        '聚餐': ('people eating a meal together around a table', 'a gathering where people are sharing a meal'),
        '旅行': ('people sightseeing at a landmark while on a trip', 'a group of tourists visiting a landmark'),
        '过节': ('people taking part in a festive holiday tradition', 'a traditional holiday celebration with festive decorations'),
        '毕业': ('a graduation ceremony with graduation gowns', 'people posing at a graduation celebration'),
        '露营': ('people camping in tents outdoors', 'a camping trip with tents'),
        '登山': ('people hiking on a mountain trail', 'a group hiking in the mountains'),
        '游泳': ('people swimming in a pool or open water', 'people at a swimming pool'),
        '运动': ('people playing a sport', 'people taking part in a sports game'),
        '野餐': ('people having a picnic outdoors', 'people sitting around food on a picnic blanket'),
        '做饭': ('people preparing food and cooking', 'a person cooking in a kitchen'),
    },
}

BACKGROUND = {
    'place': (
        'a close-up face portrait with no identifiable setting',
        'a close-up selfie with a mostly obscured background',
        'an extreme close-up of an object with no visible surroundings',
        'a screenshot or a photograph of a document',
    ),
    'event': (
        'a single person taking a close-up selfie',
        'a solo portrait without any activity',
        'an ordinary photo of a landscape with no activity or event',
        'a photograph of an everyday object with no event visible',
        'a screenshot or a photograph of a document',
    ),
}
