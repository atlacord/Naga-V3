const { Subcommand } = require('@sapphire/plugin-subcommands');
const { FlagQuizGame } = require('../../lib/games/FlagQuiz');
const { TypingQuizGame } = require('../../lib/games/TypingQuiz');


// this is the "main" command, all individual games are subcommands of command n.game | /game

class Game extends Subcommand {
    constructor(context, options) {
        super(context, {
            ...options,
            name: 'game',
            aliases: ['games'],
            description: 'Play games and earn credits!',
            subcommands: [
                {
                    name: 'flagquiz',
                    messageRun: 'flagQuizMessage',
                    chatInputRun: 'flagQuizChatInput'
                },
                {
                    name: 'typingquiz',
                    messageRun: 'typingQuizMessage',
                    chatInputRun: 'typingQuizChatInput'
                }
            ]
        });

        this.flagQuiz = new FlagQuizGame(this.container);
        this.typingQuiz = new TypingQuizGame(this.container);
    }

    async flagQuizMessage(message) {
        await this.container.utils.sendMessage(
            message.channel,
            this.flagQuiz.startingMessage
        );

        return this.flagQuiz.runQuiz(message.channel, message.author);
    }

    async flagQuizChatInput(interaction) {
        await this.container.utils.sendMessage(
            interaction,
            this.flagQuiz.startingMessage
        );

        return this.flagQuiz.runApplicationQuiz(
            interaction.channel,
            interaction.user
        );
    }

    async typingQuizMessage(message) {
        await this.container.utils.sendMessage(
            message.channel,
            this.typingQuiz.startingMessage
        );

        return this.typingQuiz.runQuiz(message.channel, message.author);
    }

    async typingQuizChatInput(interaction) {
        return this.typingQuiz.runApplicationQuiz(interaction.channel, interaction.user); // there is an optional typingQuizChatInput that uses components only but it sucks ass lol - not recommended
    }

    registerApplicationCommands(registry) {
        registry.registerChatInputCommand((builder) =>
            builder
                .setName('game')
                .setDescription('Play games and earn credits!')
                .addSubcommand((subcommand) =>
                    subcommand
                        .setName('flagquiz')
                        .setDescription('Are you a flag guru?')
                )
                .addSubcommand((subcommand) =>
                    subcommand
                        .setName('typingquiz')
                        .setDescription('How fast can you type?')
                )
        );
    }
}

module.exports = { Game };