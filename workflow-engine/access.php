<?php
// Who may open the dashboard. Any company account can use the tracker form;
// everyone else needs a line here. Emails in lower case. Takes effect at once.
return [
    'inder@openmind.in' => ['role' => 'admin'],
    'amandeep@openmind.in' => ['role' => 'user', 'processes' => ['Baxter', 'ResMed', 'PSRI', 'LOTS', 'Infres', 'VMM', 'Nihon', 'Facility', 'ONDC']],
    'naveen@openmind.in' => ['role' => 'user', 'processes' => ['Baxter', 'ResMed', 'PSRI', 'LOTS', 'Infres', 'VMM', 'Nihon', 'Facility', 'ONDC']],
    'reenu.gupta@openmind.in' => ['role' => 'user', 'processes' => ['Baxter']],
    'sagarika@openmind.in' => ['role' => 'user', 'processes' => ['ResMed']],
    'shivani@openmind.in' => ['role' => 'user', 'processes' => ['PSRI']],
    'kajal@openmind.in' => ['role' => 'user', 'processes' => ['LOTS', 'Infres', 'VMM', 'Nihon', 'Facility']],
    'deepansh@openmind.in' => ['role' => 'user', 'processes' => ['LOTS', 'Infres', 'VMM', 'Nihon', 'Facility', 'ONDC']],
    'harvinder@openmind.in' => ['role' => 'user', 'processes' => ['ONDC']],
    'kapil@openmind.in' => ['role' => 'user', 'processes' => ['Baxter', 'ResMed', 'PSRI', 'LOTS', 'Infres', 'VMM', 'Nihon', 'Facility', 'ONDC']],
    'rashmi@openmind.in' => ['role' => 'user', 'processes' => ['Baxter']],
];
